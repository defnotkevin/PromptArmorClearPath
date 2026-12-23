"""Establish the pre-existing review schema, preserving existing tables."""
from alembic import op
import sqlalchemy as sa

revision = "0001"
down_revision = None


def upgrade():
    metadata = sa.MetaData()
    definitions = {
        "users": {},
        "campaigns": {},
        "rules": {},
        "events": {},
        "submissions": {
            "submitter_id": "users",
            "campaign_id": "campaigns",
            "contact_id": "users",
        },
        "versions": {"submission_id": "submissions"},
        "attachments": {"version_id": "versions"},
        "runs": {"version_id": "versions"},
        "reviews": {"version_id": "versions", "author_id": "users"},
        "drafts": {"author_id": "users"},
    }
    for name, refs in definitions.items():
        sa.Table(
            name,
            metadata,
            sa.Column("id", sa.String, primary_key=True),
            *[
                sa.Column(
                    key,
                    sa.String,
                    sa.ForeignKey(target + ".id"),
                    nullable=False,
                    index=True,
                )
                for key, target in refs.items()
            ],
            sa.Column("data", sa.JSON, nullable=False)
        )
    metadata.create_all(op.get_bind(), checkfirst=True)


def downgrade():
    raise RuntimeError(
        "Baseline includes pre-existing review records. Restore from a backup to roll back."
    )
