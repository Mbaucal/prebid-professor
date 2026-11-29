export function pageCountIntakeResponse(request:Request,env:{DB?:D1Database},options?:{now?:number}):Promise<Response|null>;
export function pageCountPrivateResponse(request:Request,env:{DB?:D1Database},options:{site:string;bucket:R2Bucket;base:string;now?:number}):Promise<Response|null>;
