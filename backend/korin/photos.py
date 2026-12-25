from __future__ import annotations

from io import BytesIO
from typing import TYPE_CHECKING

from botocore.exceptions import BotoCoreError, ClientError
from PIL import Image

from .storage import ArchiveError

if TYPE_CHECKING:
    from mypy_boto3_s3 import S3Client

PHOTO_SIZE = 512
MAX_PHOTO_BYTES = 1024 * 1024
BUCKET = "korin-photos"


def validate_photo(data: bytes) -> bytes:
    try:
        with Image.open(BytesIO(data), formats=["JPEG"]) as image:
            if image.size != (PHOTO_SIZE, PHOTO_SIZE):
                raise ValueError
            output = BytesIO()
            # Re-encode the pixels to discard source metadata and trailing data.
            pixels = image.convert("RGB")
            pixels.info.clear()
            pixels.save(output, format="JPEG", quality=93)
            return output.getvalue()
    except (OSError, ValueError, Image.DecompressionBombError):
        raise ArchiveError(422, "Upload a cropped 512 × 512 JPEG.") from None


class Photos:
    def __init__(self, client: S3Client) -> None:
        self.client = client

    def read(self, person_id: str) -> bytes | None:
        try:
            body = self.client.get_object(Bucket=BUCKET, Key=f"{person_id}.jpg")["Body"]
            with body:
                return body.read()
        except ClientError as error:
            if error.response["Error"]["Code"] in {"NoSuchKey", "NoSuchBucket"}:
                return None
            raise ArchiveError(
                503, "Photo storage is temporarily unavailable."
            ) from None
        except BotoCoreError:
            raise ArchiveError(
                503, "Photo storage is temporarily unavailable."
            ) from None

    def replace(self, person_id: str, data: bytes) -> None:
        try:
            try:
                versioning = self.client.get_bucket_versioning(Bucket=BUCKET)
            except ClientError as error:
                if error.response["Error"]["Code"] not in {"NoSuchBucket", "404"}:
                    raise
                try:
                    self.client.create_bucket(Bucket=BUCKET)
                except ClientError as creation_error:
                    if (
                        creation_error.response["Error"]["Code"]
                        != "BucketAlreadyOwnedByYou"
                    ):
                        raise
                versioning = self.client.get_bucket_versioning(Bucket=BUCKET)
            if versioning.get("Status"):
                raise ArchiveError(503, "The photo bucket must be unversioned.")
            # One atomic overwrite retains only the newest crop in the unversioned bucket.
            self.client.put_object(
                Bucket=BUCKET,
                Key=f"{person_id}.jpg",
                Body=data,
                ContentType="image/jpeg",
            )
        except (ClientError, BotoCoreError):
            raise ArchiveError(
                503, "Photo storage is temporarily unavailable."
            ) from None
