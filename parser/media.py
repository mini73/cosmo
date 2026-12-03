MIME={
    "gyeolshare":{"application/json","text/plain"},
    "eml":{"message/rfc822"}, "msg":{"application/vnd.ms-outlook"}, "zip":{"application/zip","application/x-zip-compressed"},
    "vtt":{"text/vtt","text/plain"}, "srt":{"application/x-subrip","text/plain"},
    "pdf":{"application/pdf"},
    "png":{"image/png"},"jpg":{"image/jpeg"},"jpeg":{"image/jpeg"},"webp":{"image/webp"},
    "heic":{"image/heic","image/heif"},"htm":{"text/html"},"html":{"text/html"},
    "txt":{"text/plain"},"md":{"text/markdown","text/plain","text/x-markdown"},
    "csv":{"text/csv","text/plain","application/vnd.ms-excel"},
    "hwp":{"application/x-hwp","application/haansofthwp","application/hwp","application/vnd.hancom.hwp"},
    "hwpx":{"application/hwp+zip","application/vnd.hancom.hwpx","application/zip"},
    "doc":{"application/msword"},"xls":{"application/vnd.ms-excel"},
    "ppt":{"application/vnd.ms-powerpoint"},
}
for ext,kind in (("docx","wordprocessingml.document"),("xlsx","spreadsheetml.sheet"),("pptx","presentationml.presentation")):
    MIME[ext]={"application/vnd.openxmlformats-officedocument."+kind,"application/zip"}


def agrees(ext,declared):
    return not declared or declared=="application/octet-stream" or declared.lower() in MIME.get(ext,set())
