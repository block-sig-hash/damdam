"""Read-only catalog import. Never publishes retail rates or enables routes."""

from __future__ import annotations

import argparse
import json
import os
from collections.abc import Callable
from datetime import datetime
from decimal import Decimal
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Any

import httpx

from app.calling.margin import SOURCE, candidate


def fetch_catalog(page: Callable[[int], dict[str, Any]]) -> dict[str, Any]:
    first = page(1)
    meta = first["meta"]
    pages = int(meta["total_pages"])
    updated = meta["updated_at"]
    if not 1 <= pages <= 1000 or not datetime.fromisoformat(updated).tzinfo:
        raise ValueError("invalid supplier pagination or date")
    rows = []
    for number in range(1, pages + 1):
        result = first if number == 1 else page(number)
        current = result["meta"]
        if (
            current["page_number"] != number
            or current["updated_at"] != updated
            or current["total_pages"] != pages
            or current["total_results"] != meta["total_results"]
            or not result["data"]
        ):
            raise ValueError("inconsistent price snapshot")
        for row in result["data"]:
            candidate(row, Decimal(0))
            if not row["iso"] or not row["description"]:
                raise ValueError("missing route details")
            rows.append(row)
    if len(rows) != meta["total_results"]:
        raise ValueError("incomplete price snapshot")
    return {"source": SOURCE, "updated_at": updated, "data": rows}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--key-file", type=Path, required=True)
    args = parser.parse_args()
    token = args.key_file.read_text().strip()
    with httpx.Client(
        headers={"Authorization": "Bearer " + token}, timeout=25, follow_redirects=False
    ) as client:

        def page(number: int) -> dict[str, Any]:
            response = client.get(
                SOURCE, params={"page[size]": 1000, "page[number]": number}
            )
            response.raise_for_status()
            payload: dict[str, Any] = response.json()
            return payload

        snapshot = fetch_catalog(page)
    # Replace the prior snapshot only after all pages validate.
    with NamedTemporaryFile(
        mode="w", encoding="utf-8", dir=args.output.parent, delete=False
    ) as tmp:
        json.dump(snapshot, tmp)
    os.replace(tmp.name, args.output)
    print(snapshot["updated_at"], len(snapshot["data"]), "supplier rows")


if __name__ == "__main__":
    main()
