from __future__ import annotations

import sqlite3
from typing import Any

from app.drivers.base import DatabaseDriver


class SQLiteDriver(DatabaseDriver):

    placeholder = "?"

    def __init__(self, path: str):
        self._path = path

    def connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self._path)
        conn.row_factory = sqlite3.Row
        return conn

    def close(self, conn: Any) -> None:
        conn.close()

    def execute(self, conn: Any, sql: str) -> tuple[list[str], list[dict]]:
        cursor = conn.execute(sql)
        if cursor.description:
            columns = [desc[0] for desc in cursor.description]
            rows = [dict(zip(columns, row)) for row in cursor.fetchall()]
            return columns, rows
        conn.commit()
        return [], [{"affected_rows": cursor.rowcount}]

    def validate(self) -> None:
        conn = sqlite3.connect(self._path)
        try:
            conn.execute("SELECT 1")
        finally:
            conn.close()

    def explain_analyze(self, conn: Any, sql: str) -> dict:
        # SQLite has no runtime "ANALYZE" like PostgreSQL; EXPLAIN QUERY PLAN
        # is the equivalent the optimizer exposes. It is read-only and never
        # executes the underlying statement, so it is safe for any SQL.
        cursor = conn.execute(f"EXPLAIN QUERY PLAN {sql}")
        rows = [dict(row) for row in cursor.fetchall()]
        return {
            "command": "EXPLAIN QUERY PLAN",
            "format": "tree",
            "summary": {},
            "text": self._format_query_plan(rows),
            "rows": rows,
        }

    @staticmethod
    def _format_query_plan(rows: list[dict]) -> str:
        """Render EXPLAIN QUERY PLAN rows as an indented tree.

        Each row carries (id, parent, detail); children reference their parent's
        id, and top-level nodes have parent 0.
        """
        children: dict[int, list[dict]] = {}
        for row in rows:
            children.setdefault(row.get("parent", 0), []).append(row)

        lines: list[str] = []

        def walk(parent_id: int, depth: int) -> None:
            for row in children.get(parent_id, []):
                lines.append("  " * depth + str(row.get("detail", "")))
                walk(row["id"], depth + 1)

        walk(0, 0)
        return "\n".join(lines)

    def list_table_names(self, conn: Any) -> set[str]:
        cursor = conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
        return {row[0] for row in cursor.fetchall()}

    def get_table_info(self, conn: Any) -> list[dict]:
        cursor = conn.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        tables = []
        for row in cursor.fetchall():
            name = row["name"]
            quoted = self.quote_identifier(name)

            cols_cursor = conn.execute(f"PRAGMA table_info({quoted})")
            columns = []
            for col in cols_cursor.fetchall():
                columns.append({
                    "name": col["name"],
                    "type": col["type"],
                    "notnull": bool(col["notnull"]),
                    "pk": bool(col["pk"]),
                    "default": col["dflt_value"],
                })

            count_cursor = conn.execute(f"SELECT COUNT(*) as cnt FROM {quoted}")
            row_count = count_cursor.fetchone()["cnt"]

            fk_cursor = conn.execute(f"PRAGMA foreign_key_list({quoted})")
            foreign_keys = []
            for fk in fk_cursor.fetchall():
                foreign_keys.append({
                    "from_column": fk["from"],
                    "to_table": fk["table"],
                    "to_column": fk["to"],
                })

            idx_cursor = conn.execute(f"PRAGMA index_list({quoted})")
            indexes = []
            for idx in idx_cursor.fetchall():
                quoted_idx = self.quote_identifier(idx["name"])
                idx_info = conn.execute(f"PRAGMA index_info({quoted_idx})").fetchall()
                indexes.append({
                    "name": idx["name"],
                    "unique": bool(idx["unique"]),
                    "columns": [i["name"] for i in idx_info],
                })

            tables.append({
                "name": name,
                "columns": columns,
                "row_count": row_count,
                "foreign_keys": foreign_keys,
                "indexes": indexes,
            })
        return tables

    def get_column_names(self, conn: Any, table: str) -> list[str]:
        quoted = self.quote_identifier(table)
        cursor = conn.execute(f"PRAGMA table_info({quoted})")
        return [row["name"] for row in cursor.fetchall()]

    def get_pk_columns(self, conn: Any, table: str) -> list[str]:
        quoted = self.quote_identifier(table)
        cursor = conn.execute(f"PRAGMA table_info({quoted})")
        # pk > 0 marks PK columns; the value is the 1-based position in the key
        rows = sorted(
            (r for r in cursor.fetchall() if r["pk"] > 0),
            key=lambda r: r["pk"],
        )
        return [r["name"] for r in rows]

    def insert_row(self, conn: Any, table: str, values: dict) -> None:
        self.assert_valid_table(conn, table)
        valid_columns = set(self.get_column_names(conn, table))
        for col in values:
            if col not in valid_columns:
                raise ValueError(f"Unknown column: {col!r}")
        if not values:
            raise ValueError("No values provided for insert")
        cols = list(values.keys())
        quoted_table = self.quote_identifier(table)
        quoted_cols = ", ".join(self.quote_identifier(c) for c in cols)
        placeholders = ", ".join("?" for _ in cols)
        conn.execute(
            f"INSERT INTO {quoted_table} ({quoted_cols}) VALUES ({placeholders})",
            [values[c] for c in cols],
        )
        conn.commit()

    def update_row(self, conn: Any, table: str, pk_values: dict, updates: dict) -> int:
        self.assert_valid_table(conn, table)
        valid_columns = set(self.get_column_names(conn, table))
        if not self.get_pk_columns(conn, table):
            raise ValueError("Table has no primary key; row update not supported")
        for col in list(pk_values) + list(updates):
            if col not in valid_columns:
                raise ValueError(f"Unknown column: {col!r}")
        if not updates:
            raise ValueError("No updates provided")
        quoted_table = self.quote_identifier(table)
        set_clause = ", ".join(f"{self.quote_identifier(c)} = ?" for c in updates)
        where_clause = " AND ".join(f"{self.quote_identifier(c)} = ?" for c in pk_values)
        params = list(updates.values()) + list(pk_values.values())
        cursor = conn.execute(
            f"UPDATE {quoted_table} SET {set_clause} WHERE {where_clause}", params
        )
        conn.commit()
        return cursor.rowcount

    def delete_row(self, conn: Any, table: str, pk_values: dict) -> int:
        self.assert_valid_table(conn, table)
        valid_columns = set(self.get_column_names(conn, table))
        if not self.get_pk_columns(conn, table):
            raise ValueError("Table has no primary key; row delete not supported")
        for col in pk_values:
            if col not in valid_columns:
                raise ValueError(f"Unknown column: {col!r}")
        if not pk_values:
            raise ValueError("pk_values must not be empty")
        quoted_table = self.quote_identifier(table)
        where_clause = " AND ".join(f"{self.quote_identifier(c)} = ?" for c in pk_values)
        cursor = conn.execute(
            f"DELETE FROM {quoted_table} WHERE {where_clause}", list(pk_values.values())
        )
        conn.commit()
        return cursor.rowcount

    def get_table_data(
        self, conn: Any, table: str, limit: int, offset: int,
        sort_column: str | None = None,
        sort_direction: str = "asc",
        filters: list[dict] | None = None,
    ) -> dict:
        self.assert_valid_table(conn, table)
        quoted = self.quote_identifier(table)
        valid_columns = set(self.get_column_names(conn, table))

        where_sql, where_params = self.build_filter_clause(filters or [], valid_columns)
        order_sql = self.build_order_by(sort_column, sort_direction, valid_columns)
        if not order_sql:
            order_sql = "ORDER BY rowid DESC"

        data_sql = f"SELECT * FROM {quoted} {where_sql} {order_sql} LIMIT ? OFFSET ?"
        cursor = conn.execute(data_sql, (*where_params, limit, offset))
        columns = [desc[0] for desc in cursor.description]
        rows = [dict(row) for row in cursor.fetchall()]

        count_sql = f"SELECT COUNT(*) FROM {quoted} {where_sql}"
        count = conn.execute(count_sql, where_params).fetchone()[0]

        return {
            "columns": columns,
            "rows": rows,
            "total": count,
            "limit": limit,
            "offset": offset,
        }
