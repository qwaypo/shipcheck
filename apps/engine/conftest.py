from pathlib import Path

from spike_scan import RepoFile

FIXTURES_ROOT = Path(__file__).parent / "fixtures"
SOURCE_SUFFIXES = {".ts", ".tsx", ".js", ".jsx", ".sql"}


def load_local_fixture(name: str) -> list[RepoFile]:
    root = FIXTURES_ROOT / name
    files: list[RepoFile] = []

    for path in sorted(root.rglob("*")):
        if not path.is_file() or path.suffix not in SOURCE_SUFFIXES:
            continue

        rel = path.relative_to(root).as_posix()
        files.append(RepoFile(path=rel, content=path.read_text()))

    return files
