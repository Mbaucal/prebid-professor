import type {PageCountDetail} from '../../worker/experiments/ab-page-count-contracts.mjs';
export type PageCountTrendDay={date:string;A:number|null;B:number|null;total:number|null;scope:'recorded'|'no-receipts'|'outside-window'|'expired';partial:boolean;limited:boolean};
export type PageCountTrendModel={period:7|30;from:string;to:string;timeZone:string;asOf:string;days:PageCountTrendDay[];observedDays:number;gaps:number;totals:{A:number|null;B:number|null;total:number|null};expiredHistory:boolean;limitedDays:string[]};
export function pageCountTrend(detail:PageCountDetail,period?:7|30):PageCountTrendModel|null;
