"""Generate a single-stack CloudFormation template. Deploy once without Image, then with Image."""
import json

R = {}


def ref(n):
    return {"Ref": n}


def attr(n, a):
    return {"Fn::GetAtt": [n, a]}


def add(n, t, **props):
    R[n] = dict(Type="AWS::" + t, Properties=props)
    return ref(n)


v = add(
    "Network",
    "EC2::VPC",
    CidrBlock="10.73.0.0/16",
    EnableDnsSupport=True,
    EnableDnsHostnames=True,
)
gw = add("Internet", "EC2::InternetGateway")
add("Attach", "EC2::VPCGatewayAttachment", VpcId=v, InternetGatewayId=gw)
rt = add("Routes", "EC2::RouteTable", VpcId=v)
add(
    "Outbound",
    "EC2::Route",
    RouteTableId=rt,
    GatewayId=gw,
    DestinationCidrBlock="0.0.0.0/0",
)
R["Outbound"]["DependsOn"] = "Attach"
subs = []
for i in range(4):
    s = add(
        "Subnet" + str(i),
        "EC2::Subnet",
        VpcId=v,
        CidrBlock=f"10.73.{i}.0/24",
        AvailabilityZone={
            "Fn::Select": [
                i % 2,
                [{"Fn::Sub": "${AWS::Region}a"}, {"Fn::Sub": "${AWS::Region}b"}],
            ]
        },
    )
    if i < 2:
        add(
            "Route" + str(i),
            "EC2::SubnetRouteTableAssociation",
            RouteTableId=rt,
            SubnetId=s,
        )
    subs.append(s)


def sg(n, port, src=None):
    return add(
        n,
        "EC2::SecurityGroup",
        GroupDescription=n,
        VpcId=v,
        SecurityGroupIngress=[
            dict(
                IpProtocol="tcp",
                FromPort=port,
                ToPort=port,
                **({"SourceSecurityGroupId": src} if src else {"CidrIp": "0.0.0.0/0"}),
            )
        ],
    )


lbsg = sg("Edge", 80)
appsg = sg("App", 8000, lbsg)
dbsg = sg("Data", 5432, appsg)
dbnet = add(
    "Private",
    "RDS::DBSubnetGroup",
    DBSubnetGroupDescription="Private DB",
    SubnetIds=subs[2:],
)
add(
    "Database",
    "RDS::DBInstance",
    DBInstanceClass="db.t4g.micro",
    AllocatedStorage="20",
    Engine="postgres",
    DBName="clearpath",
    MasterUsername="cpadmin",
    MasterUserPassword=ref("Password"),
    StorageEncrypted=True,
    PubliclyAccessible=False,
    DBSubnetGroupName=dbnet,
    VPCSecurityGroups=[dbsg],
    BackupRetentionPeriod=1,
)
pool = add(
    "Pool",
    "Cognito::UserPool",
    AdminCreateUserConfig={"AllowAdminCreateUserOnly": True},
    UsernameConfiguration={"CaseSensitive": False},
)
client = add(
    "Client",
    "Cognito::UserPoolClient",
    UserPoolId=pool,
    ExplicitAuthFlows=["ALLOW_USER_PASSWORD_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"],
    PreventUserExistenceErrors="ENABLED",
)
bucket = add(
    "Files",
    "S3::Bucket",
    PublicAccessBlockConfiguration=dict(
        BlockPublicAcls=True,
        BlockPublicPolicy=True,
        IgnorePublicAcls=True,
        RestrictPublicBuckets=True,
    ),
)
repo = add("Registry", "ECR::Repository", EmptyOnDelete=True)
cluster = add("Cluster", "ECS::Cluster")
logs = add("Logs", "Logs::LogGroup", RetentionInDays=7)
assume = dict(
    Version="2012-10-17",
    Statement=[
        dict(
            Effect="Allow",
            Principal={"Service": "ecs-tasks.amazonaws.com"},
            Action="sts:AssumeRole",
        )
    ],
)


def policy(name, actions, resource):
    return dict(
        PolicyName=name,
        PolicyDocument=dict(
            Version="2012-10-17",
            Statement=[dict(Effect="Allow", Action=actions, Resource=resource)],
        ),
    )


secret = add(
    "Config",
    "SecretsManager::Secret",
    SecretString={
        "Fn::Sub": '{"DB_PASSWORD":"${Password}","SESSION_SECRET":"${SessionKey}","OPENAI_API_KEY":"${ApiKey}"}'
    },
)
add(
    "Execution",
    "IAM::Role",
    AssumeRolePolicyDocument=assume,
    ManagedPolicyArns=[
        "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
    ],
    Policies=[policy("Config", ["secretsmanager:GetSecretValue"], secret)],
)
add(
    "Runtime",
    "IAM::Role",
    AssumeRolePolicyDocument=assume,
    Policies=[
        policy(
            "Objects",
            ["s3:PutObject", "s3:GetObject"],
            {"Fn::Sub": "${Files.Arn}/uploads/*"},
        ),
        policy("SignIn", ["cognito-idp:AdminGetUser"], attr("Pool", "Arn")),
    ],
)
lb = add(
    "Balancer",
    "ElasticLoadBalancingV2::LoadBalancer",
    Subnets=subs[:2],
    SecurityGroups=[lbsg],
    LoadBalancerAttributes=[dict(Key="idle_timeout.timeout_seconds", Value="120")],
)
R["Balancer"]["DependsOn"] = "Attach"
tg = add(
    "Target",
    "ElasticLoadBalancingV2::TargetGroup",
    VpcId=v,
    Port=8000,
    Protocol="HTTP",
    TargetType="ip",
    HealthCheckPath="/health",
    HealthCheckIntervalSeconds=15,
    HealthyThresholdCount=2,
    TargetGroupAttributes=[
        dict(Key="deregistration_delay.timeout_seconds", Value="10")
    ],
)
listener = add(
    "Listener",
    "ElasticLoadBalancingV2::Listener",
    LoadBalancerArn=lb,
    Port=80,
    Protocol="HTTP",
    DefaultActions=[
        dict(Type="fixed-response", FixedResponseConfig=dict(StatusCode="403"))
    ],
)
add(
    "AllowEdge",
    "ElasticLoadBalancingV2::ListenerRule",
    ListenerArn=listener,
    Priority=1,
    Conditions=[
        dict(
            Field="http-header",
            HttpHeaderConfig=dict(
                HttpHeaderName="X-Origin-Key", Values=[ref("OriginKey")]
            ),
        )
    ],
    Actions=[dict(Type="forward", TargetGroupArn=tg)],
)
add(
    "Website",
    "CloudFront::Distribution",
    DistributionConfig=dict(
        Enabled=True,
        PriceClass="PriceClass_100",
        Origins=[
            dict(
                Id="app",
                DomainName=attr("Balancer", "DNSName"),
                CustomOriginConfig=dict(
                    OriginProtocolPolicy="http-only", OriginReadTimeout=60
                ),
                OriginCustomHeaders=[
                    dict(HeaderName="X-Origin-Key", HeaderValue=ref("OriginKey"))
                ],
            )
        ],
        DefaultCacheBehavior=dict(
            TargetOriginId="app",
            ViewerProtocolPolicy="redirect-to-https",
            AllowedMethods=["GET", "HEAD", "OPTIONS", "PUT", "PATCH", "POST", "DELETE"],
            CachePolicyId="4135ea2d-6df8-44a3-9df3-4b5a84be39ad",
            OriginRequestPolicyId="216adef6-5c7f-47e4-b989-5492eafa07d3",
            Compress=True,
        ),
    ),
)
env = dict(
    DB_HOST=attr("Database", "Endpoint.Address"),
    BUCKET=bucket,
    POOL=pool,
    CLIENT=client,
    AWS_DEFAULT_REGION=ref("AWS::Region"),
    MODEL=ref("Model"),
)
task = add(
    "Task",
    "ECS::TaskDefinition",
    Cpu="512",
    Memory="1024",
    NetworkMode="awsvpc",
    RequiresCompatibilities=["FARGATE"],
    RuntimePlatform=dict(CpuArchitecture="ARM64", OperatingSystemFamily="LINUX"),
    ExecutionRoleArn=attr("Execution", "Arn"),
    TaskRoleArn=attr("Runtime", "Arn"),
    ContainerDefinitions=[
        dict(
            Name="web",
            Image=ref("Image"),
            Essential=True,
            PortMappings=[dict(ContainerPort=8000)],
            Environment=[dict(Name=k, Value=x) for k, x in env.items()],
            Secrets=[
                dict(Name=k, ValueFrom={"Fn::Join": ["", [secret, ":" + k + "::"]]})
                for k in ["DB_PASSWORD", "SESSION_SECRET", "OPENAI_API_KEY"]
            ],
            LogConfiguration=dict(
                LogDriver="awslogs",
                Options={
                    "awslogs-group": logs,
                    "awslogs-region": ref("AWS::Region"),
                    "awslogs-stream-prefix": "web",
                },
            ),
        )
    ],
)
add(
    "Service",
    "ECS::Service",
    Cluster=cluster,
    TaskDefinition=task,
    LaunchType="FARGATE",
    DesiredCount=1,
    HealthCheckGracePeriodSeconds=90,
    NetworkConfiguration=dict(
        AwsvpcConfiguration=dict(
            AssignPublicIp="ENABLED", Subnets=subs[:2], SecurityGroups=[appsg]
        )
    ),
    LoadBalancers=[dict(ContainerName="web", ContainerPort=8000, TargetGroupArn=tg)],
)
R["Service"]["DependsOn"] = "AllowEdge"
for n in ["Task", "Service"]:
    R[n]["Condition"] = "Run"
params = {
    k: dict(Type="String", NoEcho=True)
    for k in ["Password", "SessionKey", "OriginKey", "ApiKey"]
}
params["Image"] = dict(Type="String", Default="")
params["Model"] = dict(Type="String", Default="gpt-4.1-mini")
print(
    json.dumps(
        dict(
            Parameters=params,
            Conditions={"Run": {"Fn::Not": [{"Fn::Equals": [ref("Image"), ""]}]}},
            Resources=R,
            Outputs={
                k: dict(Value=x)
                for k, x in dict(
                    URL=attr("Website", "DomainName"),
                    RegistryURI=attr("Registry", "RepositoryUri"),
                    PoolId=pool,
                    LogGroup=logs,
                    ClusterName=cluster,
                    Secret=secret,
                ).items()
            },
        )
    )
)
