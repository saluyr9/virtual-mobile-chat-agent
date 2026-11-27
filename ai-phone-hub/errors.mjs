/** Map an exception to a safe HTTP response. Database/driver internals are never sent to clients. */
export function classify(e){const m=String(e&&e.message||'');
 if(/Unauthorized/.test(m))return{status:401,message:'Unauthorized'};if(/^Not found/.test(m))return{status:404,message:'Not found'};if(/Too many attempts|Rate limit/.test(m))return{status:429,message:m};
 if(e&&(e.errcode!==undefined||/^ERR_SQLITE/.test(String(e.code||''))||/^[0-9][0-9A-Z]{4}$/.test(String(e.code||''))||/sqlite|constraint failed|syntax error|violates|database is locked|Database (timeout|worker)/i.test(m)))return{status:500,message:'Internal error',internal:true};
 if(e instanceof SyntaxError)return{status:400,message:'Invalid JSON'};return{status:400,message:m}}
