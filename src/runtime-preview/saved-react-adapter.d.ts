/** Type contract for the code-owned, exact-source preview build bridge. */
declare module '@saved-react-adapter' {
 import type {ComponentType,ReactNode} from 'react';
 export const AdRuntimeProvider:ComponentType<{runtimeUrl:string;prebidUrl?:string;prebidVersion?:string;pageKey:string;keywords:Record<string,string|readonly string[]>;signalsReady:boolean;onError:(error:unknown)=>void;onStatus?:(status:{phase?:string})=>void;children?:ReactNode}>;
 export const AdSlot:ComponentType<{id:string}>;
}
