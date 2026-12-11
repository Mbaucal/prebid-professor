export type ManualTestConsentReceipt = Readonly<{scope:'test-page-only';synthetic:true;publisherConsentVerified:false}>;
export function installManualTestConsent(win: Window, explicitlyRequested: boolean): ManualTestConsentReceipt;
export function manualTestConsentReport(requested: boolean, receipt: ManualTestConsentReceipt | null): {requested:boolean;active:boolean;mode:'test-page-only-override'|'publisher-cmp';synthetic:boolean;publisherConsentVerified:false};
