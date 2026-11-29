export function pageCountIntakeResponse(request:Request,env:{DB?:D1Database},options?:{now?:number}):Promise<Response|null>;
import type {AbSavedPackage} from './ab-tests-api.mjs';
export function pageCountPrivateResponse(request:Request,env:{DB?:D1Database},options:{site:string;bucket:R2Bucket;base:string;actor:string|{email:string};readVersion?:(id:string)=>Promise<AbSavedPackage|null>;now?:number}):Promise<Response|null>;
