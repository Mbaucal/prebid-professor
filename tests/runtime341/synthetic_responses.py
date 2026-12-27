"""Local transport responses for unchanged native SDKs; never paid demand."""
import gzip
import json
import re
from urllib.parse import parse_qs, urlsplit


def ortb_request(request):
    raw = request.post_data_buffer or b""
    if raw[:2] == b"\x1f\x8b":
        raw = gzip.decompress(raw)
    return json.loads(raw)


def ortb_banner_response(body, *, bidder, price=1.25, currency="EUR", empty=False):
    bids = []
    if not empty:
        for index, imp in enumerate(body["imp"]):
            banner = imp.get("banner", {})
            size = next(iter(banner.get("format", [])), banner)
            width, height = int(size.get("w", 300)), int(size.get("h", 250))
            bids.append({
                "id": f"local-{bidder}-{index}", "impid": imp["id"],
                "price": price, "w": width, "h": height, "mtype": 1,
                "adm": '<div data-native-qa341-creative="' + bidder +
                       '" style="width:' + str(width) + 'px;height:' + str(height) +
                       'px;background:#dfe">Local synthetic creative</div>',
                "crid": "local-qa341-" + bidder, "adomain": ["example.invalid"],
                "ext": {"prebid": {"type": "banner"}},
            })
    return {"id": body.get("id", "local"), "cur": currency,
            "seatbid": [{"seat": bidder, "bid": bids}] if bids else []}


def decode_gam_request(request):
    query = parse_qs(urlsplit(request.url).query, keep_blank_values=True)
    if request.method == "POST" and request.post_data:
        query.update(parse_qs(request.post_data, keep_blank_values=True))
    ids = query.get("dids", query.get("div_id", [""]))[0].split("~")
    if not ids[0]:
        raise AssertionError("Native GAM wire omitted explicit slot IDs; do not infer logical IDs")
    if any(not value for value in ids):
        raise AssertionError("Native GAM wire has an empty serialized slot token")
    if 'enc_prev_ius' in query:
        table = query.get('iu_parts', [''])[0].split(',')
        encoded = query['enc_prev_ius'][0].split(',')
        paths = []
        for value in encoded:
            segments=[]
            for index in value.split('/'):
                if index=='':segments.append('')
                elif re.fullmatch(r'\d+',index) and int(index)<len(table):segments.append(table[int(index)])
                else:raise AssertionError("Native GAM wire has an invalid path-table index")
            paths.append('/'.join(segments))
        path_encoding='gpt-sra-comma-to-colon'
    else:
        paths=query.get('iu', [])
        path_encoding='literal'
    if len(paths)!=len(ids) or any(not value.startswith('/') for value in paths):
        raise AssertionError("Native GAM wire lacks independent serialized GAM paths")
    values = query.get("prev_scp", query.get("scp", [""]))[0].split("|")
    return {"ids": ids, "page": parse_qs(query.get("cust_params", [""])[0]),
            "slots": {code: parse_qs(values[index]) if index < len(values) else {}
                      for index, code in enumerate(ids)},
            "entries":[{'wireId':code,'wirePath':paths[index],
                        'targeting':parse_qs(values[index]) if index<len(values) else {}}
                       for index,code in enumerate(ids)],
            "idEncoding":"gpt-dom-id-utf16-prefix-30", "pathEncoding":path_encoding,
            "method": request.method}


def gam_wire_id(native_id):
    """Pinned pubads_impl uses getDomId().substring(0,30), not full N."""
    return native_id.encode('utf-16-le',errors='surrogatepass')[:60].decode('utf-16-le',errors='surrogatepass')


def gam_wire_path(path, encoding):
    if encoding=='gpt-sra-comma-to-colon':return path.replace(',',':')
    if encoding=='literal':return path
    raise AssertionError('Unknown native GAM wire path encoding')


def bind_gam_wire(wire, captured):
    """Match explicit token + independent GAM path to real native getter rows."""
    result=[]
    for entry in wire['entries']:
        candidates=[native_id for native_id,value in captured.items()
                    if gam_wire_id(native_id)==entry['wireId'] and
                    gam_wire_path(value['path'],wire['pathEncoding'])==entry['wirePath']]
        if len(candidates)!=1:
            raise AssertionError('Native GAM wire token/path is ambiguous or unbound')
        result.append((candidates[0],entry))
    return result


def filled_gam_response(ids, *, paths, ad_ids=None, sizes=None, width=300, height=250):
    """Pinned GPT's synthetic response, keyed by actual GAM paths, never /N."""
    lines = []
    for native_id in ids:
        path = paths[native_id]
        selected_width, selected_height = (sizes or {}).get(native_id, (width, height))
        if (type(selected_width) is not int or type(selected_height) is not int or
                not 0 < selected_width <= 10000 or not 0 < selected_height <= 10000):
            raise AssertionError("A real positive numeric creative size is required")
        if not isinstance(path, str) or not path.startswith("/"):
            raise AssertionError("A real captured native slot GAM path is required")
        metadata = [None] * 34
        metadata[5], metadata[6], metadata[7] = selected_height, selected_width, False
        metadata[33] = "local-qa341-" + native_id
        ad_id = (ad_ids or {}).get(native_id)
        if ad_id:
            creative = ('<html><body style="margin:0"><script>'
                        'parent.pbjs.renderAd(document,' + json.dumps(ad_id) +
                        ');</script></body></html>')
        else:
            creative = ('<html><body style="margin:0;width:' + str(selected_width) +
                        'px;height:' + str(selected_height) + 'px;background:#dfe">'
                        'Local synthetic GAM creative</body></html>')
        lines += [json.dumps({path: metadata}, separators=(",", ":")),
                  creative.replace("\\", "\\\\").replace("\n", "\\n")]
    return "\n".join(lines) + "\n"
