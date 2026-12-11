"""SQLAlchemy 2 Core metadata. Database schema is intentionally private."""
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB, UUID, ARRAY

SCHEMA = "egoflow"
metadata = sa.MetaData(schema=SCHEMA, naming_convention={
    "ix": "ix_%(table_name)s_%(column_0_name)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
})

def uuid(name="id", **kwargs):
    return sa.Column(name, UUID(as_uuid=True), **kwargs)


def fk(name, target, **kwargs):
    return sa.ForeignKey(f"{SCHEMA}.{target}.{name}", **kwargs)


def timestamp():
    return sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now())


scenes = sa.Table("scenes", metadata,
    sa.Column("id", sa.String(80), primary_key=True),
    sa.Column("name", sa.String(200), nullable=False),
    sa.Column("dataset_version", sa.String(40), nullable=False),
    sa.Column("frame_count", sa.Integer, nullable=False),
    sa.CheckConstraint("frame_count >= 0", name="frame_count"))
frames = sa.Table("frames", metadata,
    sa.Column("id", sa.String(80), primary_key=True),
    sa.Column("scene_id", sa.String(80), fk("id", "scenes"), nullable=False),
    sa.Column("frame_index", sa.Integer, nullable=False),
    sa.Column("timestamp_us", sa.BigInteger, nullable=False),
    sa.Column("lidar_sample_data_id", sa.String(80), nullable=False),
    sa.Column("lidar_path", sa.Text, nullable=False),
    sa.Column("global_from_ego", JSONB, nullable=False),
    sa.Column("ego_from_lidar", JSONB, nullable=False),
    sa.UniqueConstraint("scene_id", "frame_index", name="uq_frames_scene_index"),
    sa.UniqueConstraint("scene_id", "id", name="uq_frames_scene_id"),
    sa.CheckConstraint("frame_index >= 0 AND timestamp_us >= 0", name="nonnegative"))
camera_samples = sa.Table("camera_samples", metadata,
    sa.Column("sample_data_id", sa.String(80), primary_key=True),
    sa.Column("frame_id", sa.String(80), fk("id", "frames"), nullable=False),
    sa.Column("channel", sa.String(24), nullable=False),
    sa.Column("timestamp_us", sa.BigInteger, nullable=False),
    sa.Column("image_path", sa.Text, nullable=False),
    sa.Column("width", sa.Integer, nullable=False),
    sa.Column("height", sa.Integer, nullable=False),
    sa.Column("intrinsics", JSONB, nullable=False),
    sa.Column("ego_from_camera", JSONB, nullable=False),
    sa.Column("global_from_ego", JSONB, nullable=False),
    sa.UniqueConstraint("frame_id", "channel", name="uq_camera_frame_channel"),
    sa.CheckConstraint("width > 0 AND height > 0 AND timestamp_us >= 0", name="valid_image"),
    sa.CheckConstraint("channel IN ('CAM_FRONT_LEFT','CAM_FRONT','CAM_FRONT_RIGHT','CAM_BACK_LEFT','CAM_BACK','CAM_BACK_RIGHT')", name="channel"))
workspaces = sa.Table("workspaces", metadata,
    uuid(primary_key=True),
    sa.Column("scene_id", sa.String(80), fk("id", "scenes"), nullable=False),
    sa.Column("name", sa.String(200), nullable=False), timestamp(),
    sa.UniqueConstraint("id", "scene_id", name="uq_workspaces_id_scene"))
tracks = sa.Table("tracks", metadata,
    uuid(primary_key=True), uuid("workspace_id", nullable=False),
    sa.Column("scene_id", sa.String(80), nullable=False),
    sa.Column("class_id", sa.String(80), nullable=False),
    sa.Column("start_frame", sa.Integer, nullable=False),
    sa.Column("end_frame", sa.Integer, nullable=True),
    sa.Column("revision", sa.Integer, nullable=False, server_default="1"),
    sa.Column("deleted_at", sa.DateTime(timezone=True)), timestamp(),
    sa.ForeignKeyConstraint(["workspace_id", "scene_id"], ["egoflow.workspaces.id", "egoflow.workspaces.scene_id"], name="fk_tracks_workspace_scene"),
    sa.ForeignKeyConstraint(["scene_id", "start_frame"], ["egoflow.frames.scene_id", "egoflow.frames.frame_index"], name="fk_tracks_start"),
    sa.ForeignKeyConstraint(["scene_id", "end_frame"], ["egoflow.frames.scene_id", "egoflow.frames.frame_index"], name="fk_tracks_end"),
    sa.UniqueConstraint("id", "scene_id", name="uq_tracks_id_scene"),
    sa.CheckConstraint("start_frame >= 0 AND (end_frame IS NULL OR end_frame >= start_frame) AND revision >= 1", name="range_revision"))
annotations = sa.Table("annotations", metadata,
    uuid(primary_key=True), uuid("track_id", nullable=False),
    sa.Column("scene_id", sa.String(80), nullable=False),
    sa.Column("frame_id", sa.String(80), nullable=False),
    sa.Column("center", ARRAY(sa.Float), nullable=False),
    sa.Column("size_lwh", ARRAY(sa.Float), nullable=False),
    sa.Column("orientation_wxyz", ARRAY(sa.Float), nullable=False),
    sa.Column("source", sa.String(16), nullable=False),
    sa.Column("review_status", sa.String(16), nullable=False, server_default="pending"),
    sa.Column("revision", sa.Integer, nullable=False, server_default="1"), timestamp(),
    sa.ForeignKeyConstraint(["track_id", "scene_id"], ["egoflow.tracks.id", "egoflow.tracks.scene_id"], name="fk_annotations_track_scene"),
    sa.ForeignKeyConstraint(["scene_id", "frame_id"], ["egoflow.frames.scene_id", "egoflow.frames.id"], name="fk_annotations_frame_scene"),
    sa.UniqueConstraint("track_id", "frame_id", name="uq_annotations_track_frame"),
    sa.CheckConstraint("source IN ('keyframe','interpolated','extrapolated')", name="source"),
    sa.CheckConstraint("review_status IN ('pending','accepted','rejected')", name="review"),
    sa.CheckConstraint("revision >= 1 AND cardinality(center) = 3 AND cardinality(size_lwh) = 3 AND cardinality(orientation_wxyz) = 4 AND 0 < ALL(size_lwh)", name="geometry_shape"))
qc_warnings = sa.Table("qc_warnings", metadata,
    uuid(primary_key=True), uuid("track_id", nullable=False),
    sa.Column("scene_id", sa.String(80), nullable=False),
    sa.Column("frame_id", sa.String(80), nullable=False),
    # Keep warning history after a generated annotation is withdrawn.
    sa.Column("annotation_id", UUID(as_uuid=True), sa.ForeignKey("egoflow.annotations.id", ondelete="SET NULL")),
    sa.Column("annotation_revision", sa.Integer, nullable=False),
    sa.Column("point_count", sa.Integer, nullable=False),
    sa.Column("reason", sa.String(120), nullable=False),
    sa.Column("status", sa.String(20), nullable=False, server_default="unread"), timestamp(),
    sa.ForeignKeyConstraint(["track_id", "scene_id"], ["egoflow.tracks.id", "egoflow.tracks.scene_id"], name="fk_qc_track_scene"),
    sa.ForeignKeyConstraint(["scene_id", "frame_id"], ["egoflow.frames.scene_id", "egoflow.frames.id"], name="fk_qc_frame_scene"),
    sa.CheckConstraint("annotation_revision >= 1 AND point_count >= 0", name="revision_points"),
    sa.CheckConstraint("status IN ('unread','acknowledged','resolved','obsolete')", name="status"))
benchmark_runs = sa.Table("benchmark_runs", metadata,
    uuid(primary_key=True),
    sa.Column("workspace_id", UUID(as_uuid=True), fk("id", "workspaces"), nullable=False),
    sa.Column("tool", sa.String(20), nullable=False),
    sa.Column("annotator_code", sa.String(80), nullable=False),
    sa.Column("config", JSONB, nullable=False), timestamp(),
    sa.Column("completed_at", sa.DateTime(timezone=True)),
    sa.CheckConstraint("tool IN ('egoflow','cvat')", name="tool"))
benchmark_events = sa.Table("benchmark_events", metadata,
    uuid(primary_key=True),
    sa.Column("run_id", UUID(as_uuid=True), fk("id", "benchmark_runs"), nullable=False),
    sa.Column("event_type", sa.String(80), nullable=False),
    sa.Column("frame_id", sa.String(80), fk("id", "frames")),
    sa.Column("track_id", UUID(as_uuid=True), fk("id", "tracks")),
    sa.Column("duration_ms", sa.Float), timestamp(),
    sa.CheckConstraint("duration_ms IS NULL OR duration_ms >= 0", name="duration"))

sa.Index("ix_tracks_workspace", tracks.c.workspace_id)
sa.Index("ix_annotations_frame", annotations.c.frame_id)
sa.Index("ix_qc_track_status", qc_warnings.c.track_id, qc_warnings.c.status)
sa.Index("ix_benchmark_events_run", benchmark_events.c.run_id)
