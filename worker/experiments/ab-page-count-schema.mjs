// Only private preparation initializes this additive, isolated schema.
const flags=['requested_a','requested_b','fallback','load_error','excluded','terminal_failure'];
const numbers=['received_count','requested_a','requested_b','executed_a','executed_b','fallback','load_error','excluded','terminal_failure'];
const counters=flags.map(key=>`${key} INTEGER NOT NULL CHECK(${key} IN (0,1))`).join(',');
const aggregate=numbers.map(key=>`${key} INTEGER NOT NULL CHECK(${key} >= 0)`).join(',');
export const pageCountDdl=[
  `CREATE TABLE abpc_collections (id TEXT PRIMARY KEY, site TEXT NOT NULL, test_id TEXT NOT NULL, identity_json TEXT NOT NULL, config_json TEXT NOT NULL, created_by TEXT NOT NULL, created_at INTEGER NOT NULL, starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL, record_id TEXT, record_sha256 TEXT, zip_sha256 TEXT, stopped_at INTEGER, UNIQUE(site,test_id,id))`,
  `CREATE TABLE abpc_pages (collection_id TEXT NOT NULL REFERENCES abpc_collections(id), page_id TEXT NOT NULL, assigned TEXT NOT NULL CHECK(assigned IN ('A','B')), assigned_at INTEGER NOT NULL, first_received_at INTEGER NOT NULL, received_date TEXT NOT NULL, expires_at INTEGER NOT NULL, daily_expires_at INTEGER NOT NULL, sequence INTEGER NOT NULL CHECK(sequence BETWEEN 0 AND 255), executed TEXT CHECK(executed IN ('A','B')), ${counters}, PRIMARY KEY(collection_id,page_id))`,
  `CREATE TABLE abpc_daily (collection_id TEXT NOT NULL REFERENCES abpc_collections(id), received_date TEXT NOT NULL, assigned TEXT NOT NULL CHECK(assigned IN ('A','B')), ${aggregate}, expires_at INTEGER NOT NULL, PRIMARY KEY(collection_id,received_date,assigned))`,
  `CREATE INDEX abpc_pages_expiry ON abpc_pages(expires_at)`,
  `CREATE INDEX abpc_daily_expiry ON abpc_daily(expires_at)`,
  `CREATE INDEX abpc_pages_collection_expiry ON abpc_pages(collection_id,expires_at)`,
  `CREATE INDEX abpc_daily_collection_expiry ON abpc_daily(collection_id,expires_at)`,
  `CREATE INDEX abpc_collections_record ON abpc_collections(site,record_id)`,
  `CREATE TRIGGER abpc_page_insert AFTER INSERT ON abpc_pages BEGIN INSERT INTO abpc_daily (collection_id,received_date,assigned,${numbers.join(',')},expires_at) VALUES (NEW.collection_id,NEW.received_date,NEW.assigned,1,NEW.requested_a,NEW.requested_b,CASE WHEN NEW.executed='A' THEN 1 ELSE 0 END,CASE WHEN NEW.executed='B' THEN 1 ELSE 0 END,NEW.fallback,NEW.load_error,NEW.excluded,NEW.terminal_failure,NEW.daily_expires_at) ON CONFLICT(collection_id,received_date,assigned) DO UPDATE SET ${numbers.map(key=>`${key}=abpc_daily.${key}+excluded.${key}`).join(',')}; END`,
  `CREATE TRIGGER abpc_page_update AFTER UPDATE ON abpc_pages BEGIN UPDATE abpc_daily SET ${flags.map(key=>`${key}=${key}+NEW.${key}-OLD.${key}`).join(',')},executed_a=executed_a+(CASE WHEN NEW.executed='A' THEN 1 ELSE 0 END)-(CASE WHEN OLD.executed='A' THEN 1 ELSE 0 END),executed_b=executed_b+(CASE WHEN NEW.executed='B' THEN 1 ELSE 0 END)-(CASE WHEN OLD.executed='B' THEN 1 ELSE 0 END) WHERE collection_id=NEW.collection_id AND received_date=NEW.received_date AND assigned=NEW.assigned; END`,
];
export const normalizePageCountDdl=sql=>(String(sql).match(/'(?:[^']|'')*'|"(?:[^"]|"")*"|\s+|[^\s'"]+/g)||[]).map(token=>/^\s+$/.test(token)?' ':token).join('').trim().replace(/;$/,'');
export const pageCountObjects=pageCountDdl.map(sql=>({name:sql.match(/^CREATE (?:TABLE|INDEX|TRIGGER) (\w+)/)[1],type:sql.match(/^CREATE (TABLE|INDEX|TRIGGER)/)[1].toLowerCase(),sql:normalizePageCountDdl(sql)})).sort((a,b)=>a.name.localeCompare(b.name));
export function validPageCountObjects(rows){return JSON.stringify(rows.map(row=>({name:row.name,type:row.type,sql:normalizePageCountDdl(row.sql)})).sort((a,b)=>a.name.localeCompare(b.name)))===JSON.stringify(pageCountObjects);}
