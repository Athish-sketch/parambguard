"""SQLAlchemy ORM models for ParambGuard."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    """Return timezone-aware current UTC timestamp."""
    return datetime.now(timezone.utc)


class User(Base):
    """Registered landowner account authenticated with a verified Gmail address."""

    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    email: Mapped[str] = mapped_column(
        String(255),
        unique=True,
        index=True,
        nullable=False,
    )
    full_name: Mapped[str] = mapped_column(String(150), default="", nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    is_gmail: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utcnow,
        nullable=False,
    )


class Plot(Base):
    """A landowner's land plot (paramb) containing protected trees."""

    __tablename__ = "plots"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    client_uuid: Mapped[str] = mapped_column(
        String(64),
        unique=True,
        index=True,
        nullable=False,
        default=lambda: str(uuid.uuid4()),
    )
    owner_email: Mapped[str | None] = mapped_column(
        String(255),
        index=True,
        nullable=True,
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    location_text: Mapped[str] = mapped_column(String(255), nullable=False)
    contractor_name: Mapped[str] = mapped_column(
        String(200), default="", nullable=False
    )
    contract_start: Mapped[str | None] = mapped_column(String(32), nullable=True)
    contract_end: Mapped[str | None] = mapped_column(String(32), nullable=True)
    boundary_geojson: Mapped[str] = mapped_column(Text, nullable=False)
    baseline_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    is_locked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utcnow,
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utcnow,
        onupdate=utcnow,
        nullable=False,
    )

    trees: Mapped[list[ProtectedTree]] = relationship(
        "ProtectedTree",
        back_populates="plot",
        cascade="all, delete-orphan",
        order_by="ProtectedTree.tag_code",
    )


class ProtectedTree(Base):
    """A tagged high-value protected tree inside a Plot."""

    __tablename__ = "protected_trees"
    __table_args__ = (
        CheckConstraint(
            "audit_status IN ('PENDING', 'VERIFIED_STANDING', 'FLAGGED_MISSING')",
            name="ck_protected_tree_audit_status",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    client_uuid: Mapped[str] = mapped_column(
        String(64),
        unique=True,
        index=True,
        nullable=False,
        default=lambda: str(uuid.uuid4()),
    )
    plot_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("plots.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    tag_code: Mapped[str] = mapped_column(String(32), nullable=False)
    species: Mapped[str] = mapped_column(String(128), nullable=False)
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    gps_accuracy_m: Mapped[float] = mapped_column(Float, nullable=False)
    compass_bearing: Mapped[float] = mapped_column(Float, nullable=False)
    cardinal_dir: Mapped[str] = mapped_column(String(16), nullable=False)
    girth_cm: Mapped[float] = mapped_column(Float, nullable=False)
    anchor_tree_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("protected_trees.id", ondelete="SET NULL"),
        nullable=True,
    )
    relative_steps: Mapped[int | None] = mapped_column(Integer, nullable=True)
    relative_bearing: Mapped[float | None] = mapped_column(Float, nullable=True)
    trunk_photo_b64: Mapped[str] = mapped_column(Text, nullable=False, default="")
    context_photo_b64: Mapped[str] = mapped_column(Text, nullable=False, default="")
    audit_status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="PENDING",
    )
    audit_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    audit_photo_b64: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utcnow,
        onupdate=utcnow,
        nullable=False,
    )

    plot: Mapped[Plot] = relationship("Plot", back_populates="trees")
    anchor_tree: Mapped[ProtectedTree | None] = relationship(
        "ProtectedTree",
        remote_side=[id],
        foreign_keys=[anchor_tree_id],
    )
