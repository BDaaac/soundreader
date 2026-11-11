import argparse
import json
from pathlib import Path

from .db import Store
from .ingest import ingest


def main() -> None:
    parser = argparse.ArgumentParser(description="SoundReader local music toolkit")
    parser.add_argument("--workdir", type=Path, default=Path(".soundlib"))
    commands = parser.add_subparsers(dest="command", required=True)
    p = commands.add_parser("ingest")
    p.add_argument("folder", type=Path)
    p.add_argument("--kind", choices=["bgm", "ambient"], default="bgm")
    args = parser.parse_args()
    store = Store(args.workdir)
    try:
        print(json.dumps(ingest(store, args.folder, args.kind), ensure_ascii=False, indent=2))
    finally:
        store.close()


if __name__ == "__main__":
    main()
