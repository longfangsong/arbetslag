import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname } from "node:path";
import type { Store } from "@arbetslag/kernel";
import type { JsonValue } from "type-fest";

export class SqliteStore implements Store {
    db: DatabaseSync;

    constructor(file: string) {
        if (file !== ":memory:") {
            mkdirSync(dirname(file), { recursive: true });
        }
        this.db = new DatabaseSync(file);
        this.db.exec("PRAGMA journal_mode = WAL;");
    }
    
    async get<T extends JsonValue>(typeName: string, id: string): Promise<T> {
        if (!this.tableExists(typeName)) {
            throw new Error(`key not found in store: ${typeName}/${id}`);
        }
        const row = this.db
            .prepare(`SELECT value FROM ${quoteIdent(typeName)} WHERE id = ?`)
            .get(id) as { value: string } | undefined;
        if (row === undefined) {
            throw new Error(`key not found in store: ${typeName}/${id}`);
        }
        return JSON.parse(row.value) as T;
    }

    async list<T extends JsonValue>(typeName: string): Promise<ReadonlyArray<T>> {
        if (!this.tableExists(typeName)) {
            return [];
        }
        const rows = this.db.prepare(`SELECT value FROM ${quoteIdent(typeName)}`).all();
        return rows.map((row) => JSON.parse(row.value as string) as T);
    }


    async set<T extends JsonValue>(typeName: string, id: string, value: T): Promise<void> {
        this.db.exec(
            `CREATE TABLE IF NOT EXISTS ${quoteIdent(typeName)} (id TEXT PRIMARY KEY, value TEXT NOT NULL)`
        );
        this.db
            .prepare(
                `INSERT INTO ${quoteIdent(typeName)} (id, value) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value`
            )
            .run(id, JSON.stringify(value));
    }

    private tableExists(typeName: string): boolean {
        const row = this.db
            .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
            .get(typeName);
        return row !== undefined;
    }
}

function quoteIdent(name: string): string {
    return `"${name.replaceAll('"', '""')}"`;
}
