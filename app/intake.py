"""Local intake contract. Sizes are bytes (decimal MB/GB)."""
import re

FILE_LIMIT = 200_000_000
BATCH_LIMIT = 1_000_000_000


class ManifestError(ValueError):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def valid_key(value):
    return isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,80}", value)


def validate_manifest(items):
    if not isinstance(items, list) or not items:
        raise ManifestError("파일 목록이 필요합니다.")
    if len(items) > 200:
        raise ManifestError("200건을 초과했습니다.", 413)
    total = 0
    seen = set()
    for item in items:
        if not isinstance(item, dict) or set(item) - {"previous", "path", "mime", "planner","require_current"} != {"key", "name", "size", "sha256"}:
            raise ManifestError("파일 명세를 확인해 주세요.")
        key, name, size, sha = (item[k] for k in ("key", "name", "size", "sha256"))
        if not valid_key(key) or not isinstance(name, str) or not 0 < len(name) <= 255:
            raise ManifestError("요청 키 또는 파일명을 확인해 주세요.")
        if any(ord(c) < 32 or c in "/\\" for c in name) or name in (".", ".."):
            raise ManifestError("유효하지 않은 파일명입니다.")
        if type(size) is not int or size < 0 or not isinstance(sha, str) or not re.fullmatch("[0-9a-f]{64}", sha):
            raise ManifestError("크기 또는 SHA-256을 확인해 주세요.")
        if "require_current" in item and (item["require_current"] is not True or "previous" not in item):
            raise ManifestError("현재 버전 확인에는 원본 ID가 필요합니다.")
        if "planner" in item and type(item["planner"]) is not bool:
            raise ManifestError("비서 허용 값을 확인해 주세요.")
        if "mime" in item and (not isinstance(item["mime"],str) or len(item["mime"])>200
                or not re.fullmatch(r"[A-Za-z0-9.+_-]+/[A-Za-z0-9.+_-]+",item["mime"])):
            raise ManifestError("MIME 형식이 올바르지 않습니다.")
        if "path" in item:
            path = item["path"]
            if (not isinstance(path, str) or len(path) > 4096 or any(ord(c) < 32 or c in "\\:" for c in path)
                    or any(part in ("", ".", "..") for part in path.split("/")) or path.split("/")[-1] != name):
                raise ManifestError("폴더 내부 상대 경로를 확인해 주세요.")
        if "previous" in item and not (isinstance(item["previous"], str) and re.fullmatch(
                "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", item["previous"])):
            raise ManifestError("기존 버전 ID를 확인해 주세요.")
        if key in seen:
            raise ManifestError("파일 요청 키가 중복됩니다.", 409)
        seen.add(key)
        total += size
        if size > FILE_LIMIT or total > BATCH_LIMIT:
            raise ManifestError("파일 또는 배치 용량 한도를 초과했습니다.", 413)
    return items
