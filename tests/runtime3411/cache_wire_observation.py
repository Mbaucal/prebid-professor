"""Read native zero-deal identity from the exact intercepted Primary GAM wire."""


def capture_native_zero(page, wire):
    if wire['stage'] != 'refresh':
        return []
    observed = []
    for entry in wire['entries']:
        if not entry['wirePath'].endswith('/CustomPrimary'):
            continue
        for selector in entry['targeting'].get('hb_adid_pubmatic', []):
            actual = page.evaluate('''id => {
                const bid = pbjs.getBidResponseByAdId(id);
                if (!bid) return null;
                return {adId:bid.adId,nativeId:bid.adUnitCode,bidder:bid.bidderCode,
                    auctionId:bid.auctionId,cpm:bid.cpm,cpmType:typeof bid.cpm,
                    dealId:bid.dealId??null,lookupAdId:bid.adId,lookupCpm:bid.cpm,
                    lookupCpmType:typeof bid.cpm,lookupDealId:bid.dealId??null,
                    capturedAt:Date.now(),
                    nativeAdserverTargeting:JSON.parse(JSON.stringify(bid.adserverTargeting||{}))};
            }''', selector)
            if actual is not None:
                observed.append({**actual, 'wireSelector': selector,
                    'wireStage': wire['stage'], 'wireId': entry['wireId'],
                    'wirePath': entry['wirePath'], 'wireAt': wire['at']})
    return observed
