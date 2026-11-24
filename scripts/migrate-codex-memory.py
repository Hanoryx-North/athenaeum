"""Replace the legacy Codex instructions and connect Codex to the live source checkout."""

from pathlib import Path
import json
import os
import re
import shutil
import subprocess
import tempfile
import tomllib


def replace_file(path: Path, data: bytes) -> None:
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as temporary:
        target = Path(temporary.name)
        try:
            temporary.write(data)
            temporary.flush()
            shutil.copymode(path, target)
            os.replace(target, path)
        finally:
            target.unlink(missing_ok=True)


def main() -> None:
    source = Path(__file__).resolve().parents[1]
    codex = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex")
    config_path = (codex / "config.toml").resolve(strict=True)
    config_text = config_path.read_bytes().decode("utf-8")
    config = tomllib.loads(config_text)
    server = config.get("mcp_servers", {}).get("athenaeum", {})
    args = server.get("args", [])
    launcher = source / "packages/integrations/scripts/live-mcp.mjs"
    if (
        not isinstance(args, list)
        or not all(isinstance(arg, str) for arg in args)
        or not any(
            flag == "--caller" and value == "codex"
            for flag, value in zip(args, args[1:])
        )
    ):
        raise SystemExit("The installed Codex connection does not match this migration.")

    if Path(args[0]).name == "athenaeum-integrations.mjs" and args[1] == "mcp":
        updated_args = [str(launcher), *args[2:]]
    elif Path(args[0]).name == launcher.name:
        updated_args = [str(launcher), *args[1:]]
    else:
        raise SystemExit("The installed Codex connection does not match this migration.")

    # Change only the args in the existing server table and leave the other TOML bytes alone.
    updated_config = config_text
    if updated_args != args:
        section = re.search(
            r"(?ms)^\[mcp_servers\.athenaeum\][ \t]*\r?\n.*?(?=^\[|\Z)",
            config_text,
        )
        if not section:
            raise SystemExit("Could not locate the installed Codex server table.")
        updated_section, count = re.subn(
            r"(?m)^([ \t]*args[ \t]*=[ \t]*)\[[^\r\n]*\](?=[ \t]*(?:#.*)?\r?$)",
            lambda match: match[1] + json.dumps(updated_args, ensure_ascii=False),
            section[0],
            count=1,
        )
        updated_config = config_text[:section.start()] + updated_section + config_text[section.end():]
        server["args"] = updated_args
        if count != 1 or tomllib.loads(updated_config) != config:
            raise SystemExit("Could not safely replace the Codex server arguments.")

    subprocess.run(
        [server["command"], launcher, "--version"],
        check=True,
        stdout=subprocess.DEVNULL,
    )

    instructions = (codex / "AGENTS.md").resolve()
    text = instructions.read_bytes() if instructions.exists() else b""
    cleaned, blocks = re.subn(
        rb"(?ms)^<!-- athenaeum:begin \(managed by `athenaeum setup`\) -->\r?\n"
        rb".*?^<!-- athenaeum:end -->[ \t]*(?:\r?\n|$)",
        b"",
        text,
    )
    if b"<!-- athenaeum:begin" in cleaned or b"<!-- athenaeum:end" in cleaned:
        raise SystemExit("Found an unrecognized managed block. No files were changed.")

    for path, data in [(config_path, updated_config.encode("utf-8")), (instructions, cleaned)]:
        if path == instructions and blocks == 0:
            continue
        if path.read_bytes() == data:
            continue
        backup = path.with_name(path.name + ".pre-background-migration")
        if not backup.exists():
            shutil.copy2(path, backup)
        replace_file(path, data)

    print("Migration complete. Quit and reopen Codex, then start a new thread.")


if __name__ == "__main__":
    main()
