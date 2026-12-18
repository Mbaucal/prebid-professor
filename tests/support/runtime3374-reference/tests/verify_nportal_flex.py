"""Nportal measurements on a reduced reproduction of the observed flex wrappers.
Runs locally with network blocked. Ad slots and anchor are the publisher's DOM IDs.
The CSS under test must come only from the tested JS file.
"""
import verify_nportal as v

def flex_html(slots):
    result=['''<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
    <style>body{margin:0}.bnr{display:flex;justify-content:center;align-items:center}
    .bnr-wrapper{display:flex;min-width:300px;align-items:center;justify-content:center}
    </style></head><body>''']
    for dom in slots:
        if dom == v.SPECIAL:
            result.append('<div style="height:2100px"></div>')
        cls = 'wrapperAd lazyAd' if dom in v.BTF else 'wrapperAd'
        slot = f'<div id="{dom}" class="{cls}"></div>'
        if dom=='Adhesion':
            result.append('<div data-copy="active">'+slot+'</div>')
        else:
            group='bnr intext' if dom.startswith('In_Text_') else 'bnr'
            result.append(f'<div class="{group}"><div class="bnr-wrapper" data-copy="active">{slot}</div></div>')
    return ''.join(result)+'<div style="height:1800px"></div></body></html>'

v.html=flex_html
if __name__=='__main__':
    raise SystemExit(v.main())
