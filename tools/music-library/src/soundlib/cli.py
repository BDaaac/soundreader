import argparse
import json
from pathlib import Path

from .db import Store
from .ingest import ingest
from .demand import gaps, palette
from .models import Demand


def main() -> None:
    parser = argparse.ArgumentParser(description="SoundReader local music toolkit")
    parser.add_argument("--workdir", type=Path, default=Path(".soundlib"))
    commands = parser.add_subparsers(dest="command", required=True)
    p = commands.add_parser("ingest")
    p.add_argument("folder", type=Path)
    p.add_argument("--kind", choices=["bgm", "ambient"], default="bgm")
    for name in ("demand", "gaps"):
        p = commands.add_parser(name)
        p.add_argument("file", type=Path)
    args = parser.parse_args()
    store = Store(args.workdir)
    try:
        if args.command == "ingest":
            result = ingest(store, args.folder, args.kind)
        else:
            demand = Demand.model_validate_json(args.file.read_text(encoding="utf-8-sig"))
            if args.command == "gaps":
                result = {"gaps": gaps(demand, store.tracks())}
            else:
                result = {"histogram": {k: getattr(demand, k) for k in
                                       ("cue", "intensity", "setting", "ambient")},
                          "slots": [s.model_dump() for s in palette(demand)]}
        print(json.dumps(result, ensure_ascii=False, indent=2))
    finally:
        store.close()


if __name__ == "__main__":
    main()
