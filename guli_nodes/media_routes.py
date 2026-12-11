"""素材加载 HTTP 边界：流式上传、分页扫描、按需预览与缓存释放。"""
from __future__ import annotations

import asyncio
import hashlib
import itertools
import os
from pathlib import Path
import uuid
from urllib.parse import unquote

from .media_store import CACHE_BYTES, EXTENSIONS, resolve_media_path, make_record, preview, evict_preview, select_directory

_registered = False
_io_limit = None


def register_media_routes():
    global _registered, _io_limit
    try:
        from server import PromptServer
        from aiohttp import web
        import folder_paths
    except ImportError:
        return
    if _registered or getattr(PromptServer, "instance", None) is None:
        return
    routes = PromptServer.instance.routes
    _io_limit = asyncio.Semaphore(3)

    def category_of(value, *, auto=False):
        if auto and value == "auto":
            return value
        if value not in EXTENSIONS:
            raise ValueError("素材分类无效，请选择图像、视频或音频。")
        return value

    async def worker(function, *args, **kwargs):
        async with _io_limit:
            return await asyncio.to_thread(function, *args, **kwargs)

    @routes.post("/guli/media/select-directory")
    async def choose(request):
        try:
            return web.json_response({"path": await asyncio.to_thread(select_directory)})
        except Exception as exc:
            return web.json_response({"error": str(exc)}, status=400)

    @routes.post("/guli/media/upload")
    async def upload(request):
        temporary = None
        created = None
        try:
            category = category_of(request.query.get("category"))
            reader = await request.multipart()
            part = await reader.next()
            if part is None or not part.filename:
                raise ValueError("没有收到素材文件，请重新选择文件。")
            name = Path(unquote(part.filename).replace("\\", "/")).name
            suffix = Path(name).suffix.lower()
            if suffix not in EXTENSIONS[category]:
                raise ValueError("文件格式与当前分类不符。")
            target_root = Path(folder_paths.get_input_directory()) / "guli_media"
            target_root.mkdir(parents=True, exist_ok=True)
            temporary = target_root / (".upload-" + uuid.uuid4().hex)
            digest = hashlib.sha256()
            # aiohttp 的分块读取避免将大视频读入服务端内存。
            with temporary.open("wb") as output:
                while chunk := await part.read_chunk(1024 * 1024):
                    digest.update(chunk)
                    await asyncio.to_thread(output.write, chunk)
            signature = digest.hexdigest()
            target = target_root / (signature + suffix)
            if not target.exists():
                os.replace(temporary, target)
                created = target
            record = await worker(make_record, target, category, signature=signature)
            record["name"] = name
            return web.json_response({"record": record})
        except Exception as exc:
            if created:
                created.unlink(missing_ok=True)
            return web.json_response({"error": str(exc)}, status=400)
        finally:
            if temporary:
                temporary.unlink(missing_ok=True)

    def scan_page(folder, category, recursive, offset):
        directory = resolve_media_path(folder, missing_ok=True)
        if not directory.exists():
            raise ValueError("素材路径不存在，请检查服务器上的文件或文件夹路径；浏览器本机文件请复制文件后粘贴或直接上传。")
        def candidates():
            if directory.is_file():
                yield directory
            elif recursive:
                for current, folders, files in os.walk(directory, followlinks=False):
                    folders.sort()
                    for name in sorted(files):
                        yield Path(current) / name
            else:
                yield from sorted((p for p in directory.iterdir() if p.is_file()), key=lambda p: p.name.casefold())
        page = list(itertools.islice(candidates(), offset, offset + 101))
        records, errors, skipped = [], [], 0
        for p in page[:100]:
            detected = next((key for key, suffixes in EXTENSIONS.items() if p.suffix.lower() in suffixes), None) if category == "auto" else category
            if detected is None or p.suffix.lower() not in EXTENSIONS[detected]:
                skipped += 1
                continue
            try:
                # resolve() 后再次校验，目录内的符号链接也不能越过许可边界。
                p = resolve_media_path(str(p))
                records.append(make_record(p, detected))
            except Exception as exc:
                errors.append({"name": p.name, "error": str(exc)})
        return {"records": records, "skipped": skipped, "errors": errors, "next_offset": offset + 100 if len(page) > 100 else None}

    @routes.post("/guli/media/scan")
    async def scan(request):
        try:
            body = await request.json()
            category = category_of(body.get("category"), auto=True)
            offset = max(0, int(body.get("offset", 0)))
            result = await worker(scan_page, body.get("path"), category, body.get("recursive") is True, offset)
            return web.json_response(result)
        except Exception as exc:
            return web.json_response({"error": str(exc)}, status=400)

    class PreviewResponse(web.FileResponse):
        async def prepare(self, request):
            try:
                return await super().prepare(request)
            finally:
                # 单个超大兼容预览只在传输时保留，不能被普通缓存配额提前删掉。
                if getattr(self, "_guli_transient", False):
                    try:
                        self._guli_cache_file.unlink(missing_ok=True)
                    except OSError:
                        pass

    @routes.get("/guli/media/preview")
    async def get_preview(request):
        try:
            category = category_of(request.query.get("category"))
            p = resolve_media_path(request.query.get("path"))
            if p.suffix.lower() not in EXTENSIONS[category]:
                raise ValueError("文件格式与素材分类不一致。")
            kind = request.query.get("kind", "thumb")
            if kind == "raw":
                target = p
            else:
                target = await worker(preview, p, category, playable=kind == "play", full_image=kind == "image")
            response = PreviewResponse(target)
            response._guli_cache_file = target
            response._guli_transient = kind != "raw" and target.stat().st_size > CACHE_BYTES
            response.headers["Cache-Control"] = "private, max-age=3600"
            response.headers["X-Content-Type-Options"] = "nosniff"
            return response
        except (ValueError, OSError) as exc:
            return web.json_response({"error": str(exc)}, status=404)
        except Exception as exc:
            return web.json_response({"error": f"预览生成失败：{exc}"}, status=400)

    @routes.post("/guli/media/evict")
    async def evict(request):
        try:
            body = await request.json()
            values = body.get("paths", [])
            if not isinstance(values, list):
                raise ValueError("缓存清理路径应为数组。")
            for value in values:
                await worker(evict_preview, value)
            return web.json_response({"ok": True})
        except Exception as exc:
            return web.json_response({"error": str(exc)}, status=400)

    _registered = True
