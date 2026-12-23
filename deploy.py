"""Run with python deploy.py create | status | publish | users | key"""
import boto3, json, sys, os, time, subprocess, secrets, base64, pathlib
from botocore.exceptions import ClientError

os.environ.setdefault("AWS_DEFAULT_REGION", "us-east-1")
stack = os.getenv("STACK", "clearpath-review")
cf = boto3.client("cloudformation")
tmp = pathlib.Path(".deploy")
tmp.mkdir(exist_ok=True, mode=0o700)


def key():
    if os.getenv("OPENAI_API_KEY"):
        return os.environ["OPENAI_API_KEY"]
    if os.path.isfile(".env"):
        for l in open(".env"):
            if l.startswith("OPENAI_API_KEY="):
                return l.split("=", 1)[1].strip().strip('"').strip("'")
    return ""


def params(**kw):
    return [dict(ParameterKey=k, ParameterValue=v) for k, v in kw.items()]


def status():
    s = cf.describe_stacks(StackName=stack)["Stacks"][0]
    print(s["StackStatus"], flush=True)
    return {x["OutputKey"]: x["OutputValue"] for x in s.get("Outputs", [])}


cmd = sys.argv[1]
template = subprocess.check_output([sys.executable, "infra.py"]).decode()
if cmd == "create":
    cf.create_stack(
        StackName=stack,
        Capabilities=["CAPABILITY_IAM"],
        TemplateBody=template,
        Parameters=params(
            Password=secrets.token_hex(20),
            SessionKey=secrets.token_hex(32),
            OriginKey=secrets.token_hex(32),
            ApiKey=key(),
            Model=os.getenv("MODEL", "gpt-4.1-mini"),
        ),
    )
    print("Stack creation started")
    sys.exit()
out = status()
if cmd == "status":
    print(out.get("URL", "Waiting for outputs"))
    for e in cf.describe_stack_events(StackName=stack)["StackEvents"]:
        if "FAILED" in e["ResourceStatus"]:
            print(e["LogicalResourceId"], e.get("ResourceStatusReason", "")[:300])
elif cmd == "users":
    c = boto3.client("cognito-idp")
    f = tmp / "accounts.txt"
    for n in ["reviewer", "marketing", "manager", "affiliate"]:
        data = dict(UserPoolId=out["PoolId"], Username=n)
        try:
            c.admin_create_user(**data, MessageAction="SUPPRESS")
        except c.exceptions.UsernameExistsException:
            continue
        pw = secrets.token_hex(10) + "Aa2!"
        c.admin_set_user_password(**data, Password=pw, Permanent=True)
        with open(f, "a") as h:
            print(n, pw, file=h)
        f.chmod(0o600)
    print("Credentials in .deploy/accounts.txt")
elif cmd in ("publish", "key"):
    if cmd == "key" and not key():
        sys.exit("Missing OPENAI_API_KEY")
    updates = {"ApiKey": key()} if key() else {}
    if cmd == "publish":
        uri = out["RegistryURI"]
        tag = uri + ":release-" + str(int(time.time()))
        import tempfile

        auth = boto3.client("ecr").get_authorization_token()["authorizationData"][0]
        with tempfile.TemporaryDirectory() as config:
            path = pathlib.Path(config) / "config.json"
            path.write_text(
                json.dumps(
                    {"auths": {uri.split("/")[0]: {"auth": auth["authorizationToken"]}}}
                )
            )
            path.chmod(0o600)
            host = (
                os.getenv("DOCKER_HOST")
                or subprocess.check_output(
                    [
                        "docker",
                        "context",
                        "inspect",
                        "--format",
                        "{{.Endpoints.docker.Host}}",
                    ],
                    text=True,
                ).strip()
            )
            subprocess.run(["docker", "tag", "clearpath", tag], check=True)
            subprocess.run(
                ["docker", "--config", config, "--host", host, "push", tag], check=True
            )
        updates["Image"] = tag
    prev = [
        dict(ParameterKey=k, UsePreviousValue=True)
        for k in json.loads(template)["Parameters"]
        if k not in updates
    ]
    cf.update_stack(
        StackName=stack,
        TemplateBody=template,
        Capabilities=["CAPABILITY_IAM"],
        Parameters=prev + params(**updates),
    )
    if cmd == "key":
        cf.get_waiter("stack_update_complete").wait(StackName=stack)
        ecs = boto3.client("ecs")
        cluster = out["ClusterName"]
        for svc in ecs.list_services(cluster=cluster)["serviceArns"]:
            ecs.update_service(cluster=cluster, service=svc, forceNewDeployment=True)
    print("https://" + out["URL"])
