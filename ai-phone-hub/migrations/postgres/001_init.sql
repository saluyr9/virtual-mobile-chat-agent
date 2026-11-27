-- GENERATED from ../001_init.sql (INT->BIGINT: ms timestamps overflow 32-bit; INTEGER PRIMARY KEY->BIGSERIAL). UNTESTED on a real PostgreSQL server.
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE,pw TEXT,created BIGINT);
CREATE TABLE IF NOT EXISTS sessions(h TEXT PRIMARY KEY,user_id TEXT REFERENCES users(id) ON DELETE CASCADE,exp BIGINT);
CREATE TABLE IF NOT EXISTS phones(id TEXT PRIMARY KEY,user_id TEXT REFERENCES users(id) ON DELETE CASCADE,name TEXT,status TEXT,provider TEXT,provider_device_id TEXT,android_env_id TEXT,storage_ns TEXT,config_ns TEXT,network TEXT,created BIGINT,updated BIGINT,deleted_at BIGINT);
CREATE TABLE IF NOT EXISTS conversations(id TEXT PRIMARY KEY,phone_id TEXT REFERENCES phones(id) ON DELETE CASCADE,user_id TEXT);
CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY,user_id TEXT REFERENCES users(id) ON DELETE CASCADE,instruction TEXT,status TEXT,params TEXT,created BIGINT,finished BIGINT);
CREATE TABLE IF NOT EXISTS targets(id TEXT PRIMARY KEY,task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,phone_id TEXT REFERENCES phones(id) ON DELETE CASCADE,status TEXT,step TEXT,started BIGINT,finished BIGINT,result TEXT,error TEXT);
CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY,conv_id TEXT REFERENCES conversations(id) ON DELETE CASCADE,task_id TEXT,role TEXT,body TEXT,created BIGINT);
CREATE TABLE IF NOT EXISTS logs(id BIGSERIAL PRIMARY KEY,user_id TEXT,phone_id TEXT,task_id TEXT,kind TEXT,line TEXT,at BIGINT);
CREATE TABLE IF NOT EXISTS audit(id BIGSERIAL PRIMARY KEY,user_id TEXT,action TEXT,detail TEXT,at BIGINT);
CREATE TABLE IF NOT EXISTS networks(id TEXT PRIMARY KEY,user_id TEXT REFERENCES users(id) ON DELETE CASCADE,name TEXT,provider TEXT,secret TEXT,status TEXT,phone_id TEXT REFERENCES phones(id) ON DELETE SET NULL,last_checked BIGINT);
CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY,user_id TEXT REFERENCES users(id) ON DELETE CASCADE,provider TEXT,label TEXT,status TEXT,last_verified BIGINT);
CREATE TABLE IF NOT EXISTS account_phones(account_id TEXT REFERENCES accounts(id) ON DELETE CASCADE,phone_id TEXT REFERENCES phones(id) ON DELETE CASCADE,PRIMARY KEY(account_id,phone_id));
