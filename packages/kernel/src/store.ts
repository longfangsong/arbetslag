import type { JsonValue } from "type-fest";

export interface Store {
    get<T extends JsonValue>(typeName: string, id: string): Promise<T>;
    set<T extends JsonValue>(typeName: string, id: string, value: T): Promise<void>;
    list<T extends JsonValue>(typeName: string): Promise<ReadonlyArray<T>>;
}