// node --import ./test-support/pgfake-setup.mjs --test   → runs the whole suite through PgDatabase + fake pg
import {Hub} from '../core.mjs';import {PgDatabase} from '../pg.mjs';
const fake=new URL('./fake-pg.mjs',import.meta.url).href;
Hub.makeDb=({file})=>new PgDatabase('fake:'+file,{pgModule:fake});
process.env.HUB_TEST_DIALECT='postgres';
