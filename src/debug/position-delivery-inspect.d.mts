export interface PositionDeliveryOptions { adUnit?: string; bidder?: string; root?: unknown; now?: number }
export interface PositionDeliveryReport {
 schemaVersion: 1; kind: 'position-delivery'; status: string; scope: {adUnit: string | null; bidder: string | null}; frame: string;
 generatedAt: number | null; limits: Record<string,number>; truncated: Record<string,number>; availability: Record<string,string>;
 auction: {id: string | null; status: string; source: string | null; ageMs: number | null; completed: boolean | null};
 rules: {events: Array<Record<string,unknown>>; accounts: Array<Record<string,unknown>>};
 bids: {requests: Array<Record<string,unknown>>; responses: Array<Record<string,unknown>>; timeouts: Array<Record<string,unknown>>; rejections: Array<Record<string,unknown>>; noBids: Array<Record<string,unknown>>; unmatched: number};
 signals: Record<'schain'|'gpid'|'pps',Record<string,string>>;
 gam: {slots: Array<Record<string,unknown>>; events: Array<Record<string,unknown>>; latest: Record<string,unknown>; correlation: {status:string;reason:string}; outcome:string; noFillReason:string; captureStatus?: string | null};
 readiness: {ready:boolean|null;phase:string;epoch:number|null;events:Array<Record<string,unknown>>};
 cache: {selection:Record<string,unknown>|null;scope:string};
 findings: Array<{code:string;message:string}>; limitations: string[]; http?: Record<string,unknown>;
}
export function inspectPositionDelivery(options?: PositionDeliveryOptions): PositionDeliveryReport;
export function capturePositionDelivery(options?: PositionDeliveryOptions): unknown;
export function positionDeliveryInspectCommand(options?: Pick<PositionDeliveryOptions,'adUnit'|'bidder'>): string;
export function positionDeliveryCaptureCommand(options?: Pick<PositionDeliveryOptions,'adUnit'|'bidder'>): string;
