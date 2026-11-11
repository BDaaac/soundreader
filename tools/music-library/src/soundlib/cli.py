import argparse
import json
import sys
from pathlib import Path

from .db import Store
from .demand import gaps, palette
from .ingest import ingest
from .models import Demand


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="SoundReader local music toolkit")
    parser.add_argument("--workdir", type=Path, default=Path(".soundlib"))
    commands = parser.add_subparsers(dest="command", required=True)
    p = commands.add_parser("ingest")
    p.add_argument("folder", type=Path)
    p.add_argument("--kind", choices=["bgm", "ambient"], default="bgm")
    for name in ("demand", "gaps"):
        p = commands.add_parser(name)
        p.add_argument("file", type=Path)
    p = commands.add_parser("tag")
    p.add_argument("--kind", choices=["bgm", "ambient"], default="bgm")
    p.add_argument("--blind", action="store_true")
    p.add_argument("--no-clap", action="store_true")
    p.add_argument("--model", default="gemini-3.5-flash-lite")
    p.add_argument("--limit", type=int)
    p = commands.add_parser("evaluate")
    p.add_argument("--output", type=Path)
    p = commands.add_parser("search")
    p.add_argument("query")
    p.add_argument("--limit", type=int, default=10)
    p = commands.add_parser("review")
    p.add_argument("--port", type=int, default=8765)
    p = commands.add_parser(
        "rate", help="Explicit review decision; use --simulated for smoke tests"
    )
    p.add_argument("id")
    p.add_argument("rating", type=int, choices=[-1, 0, 1])
    p.add_argument("--tags", help="JSON object of final tags")
    p.add_argument("--simulated", action="store_true")
    p = commands.add_parser("carry-review", help="Explicitly copy a superseded source review")
    p.add_argument("old_id")
    p.add_argument("new_id")
    p = commands.add_parser("process")
    p.add_argument("--bgm-lufs", type=float, default=-21)
    p.add_argument("--ambient-lufs", type=float, default=-30)
    p.add_argument("--fade", type=float, default=2.5)
    p.add_argument("--workers", type=int, default=1)
    p = commands.add_parser("export")
    p.add_argument("root", type=Path)
    p = commands.add_parser("schemas")
    p.add_argument("root", type=Path, nargs="?", default=Path("schemas"))
    args = parser.parse_args()
    store = Store(args.workdir)
    try:
        if args.command == "ingest":
            result = ingest(store, args.folder, args.kind)
        elif args.command == "tag":
            from .tagging import tag_library

            result = tag_library(
                store, args.kind, args.blind, not args.no_clap, args.model, args.limit
            )
        elif args.command == "evaluate":
            from .db import atomic_json
            from .evaluate import accuracy_report

            result = accuracy_report(store)
            atomic_json(args.output or store.root / "accuracy.json", result)
        elif args.command == "search":
            from .clap import Clap

            result = {"results": Clap(store.root).search(store, args.query, args.limit)}
        elif args.command == "review":
            import uvicorn

            from .review import create_app

            uvicorn.run(create_app(store.root), host="127.0.0.1", port=args.port)
            return
        elif args.command == "carry-review":
            from .review import review_track

            old = store.get(args.old_id)
            if old.get("superseded_by") != args.new_id or not old["reviewed"]:
                raise ValueError("Old track must be reviewed and superseded by the new track")
            result = review_track(
                store, args.new_id, old["rating"], old["tags"], old.get("simulated_review", False)
            )
        elif args.command == "rate":
            from .review import review_track

            result = review_track(
                store,
                args.id,
                args.rating,
                json.loads(args.tags) if args.tags else None,
                args.simulated,
            )
        elif args.command == "process":
            from .process import process_library

            result = process_library(
                store, args.bgm_lufs, args.ambient_lufs, args.fade, args.workers
            )
        elif args.command == "export":
            from .export import export_library

            result = export_library(store, args.root)
        elif args.command == "schemas":
            from .export import write_schemas

            write_schemas(args.root)
            result = {"schemas": str(args.root)}
        else:
            demand = Demand.model_validate_json(args.file.read_text(encoding="utf-8-sig"))
            if args.command == "gaps":
                result = {"gaps": gaps(demand, store.tracks())}
            else:
                result = {
                    "histogram": {
                        k: getattr(demand, k) for k in ("cue", "intensity", "setting", "ambient")
                    },
                    "slots": [s.model_dump() for s in palette(demand)],
                }
        print(json.dumps(result, ensure_ascii=False, indent=2))
        if result.get("errors"):
            raise SystemExit(1)
    except RuntimeError as exc:
        print(str(exc), file=sys.stderr)
        raise SystemExit(1) from None
    finally:
        store.close()


if __name__ == "__main__":
    main()
