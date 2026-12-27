"""Configured 500px OFF rule controls, separate from Automatic display rules.

The saved ALO/Novosti rule shapes are tested on synthetic inventory. This is
not an assertion that a historical effective config is a current source draft.
"""
import lazy_lifecycle_native as common

KIND = 'runtime3413-original-zip-configured-500'
state = common.state
peer_entries = common.peer_entries
primary_entries = common.primary_entries
current_peer = common.current_peer
geometry = common.geometry
checkpoint = common.checkpoint
check_no_demand = common.check_no_demand


def selected(artifact):
    return artifact['scenario'] == 'configured-500'


def cases(artifact):
    return ['configured-recovery'] if selected(artifact) else []


def decorate_html(html, artifact):
    zero = '<style id="qa3413-configured-zero">#publisher-peer{width:0!important;min-width:0!important;max-width:0!important}</style>'
    # Preserve refresh settings; the healthy ATF naturally scrolls out of view
    # before recovery waits, while the BTF stays below the actual viewport.
    layout = '<style>#publisher-primary{position:absolute}</style>'
    return common.decorate_html(html, artifact).replace('</head>', zero + layout + '</head>')


def init_script(artifact):
    return common.DOM_OBSERVER


def clamp(page, zero):
    page.evaluate("""zero => {
      const el=__qa3413DOM.host();
      for(const key of ['width','min-width','max-width'])
        if(zero)el.style.setProperty(key,'0px','important');else el.style.removeProperty(key);
    }""", zero)


def run(page, row, artifact, advance, until, check, transport=None):
    check(artifact['mode'] == 'off' and artifact['projection'] == 'gam-only', 'Configured rule control must remain ordinary OFF')
    until(page, lambda: len(primary_entries(row)) == 1, 'Healthy ATF did not load beside the initially zero-width configured BTF')
    advance(page, 500)
    first_host = geometry(page)['hostToken']
    check(geometry(page)['width'] == 0 and not peer_entries(row), 'Initially zero-width configured BTF reached GAM')
    checkpoint(page, row, 'configured-initial-zero')
    page.evaluate("document.getElementById('qa3413-configured-zero').remove()")
    until(page, lambda: bool(current_peer(page)), 'Initially zero-width configured host did not become owned after restoration')
    advance(page, 500)
    first = current_peer(page)
    g = geometry(page)
    check(g['hostToken'] == first_host and g['width'] > 0 and g['top'] > g['viewportHeight'] + 500
          and not peer_entries(row), 'Restored configured host requested outside its saved 500px margin')
    checkpoint(page, row, 'configured-restored-far')

    # Real DOM and real IO: clamp before moving into the configured margin.
    # At +200px the slot is 0% visible but its saved render distance admits it
    # once width is usable. Automatic 50% visibility has no role in this test.
    clamp(page, True)
    common.scroll_peer(page, distance=200)
    advance(page, 1000)
    g = geometry(page)
    check(g['width'] == 0 and g['viewportHeight'] < g['top'] < g['viewportHeight'] + 500
          and not peer_entries(row), 'Zero-width configured margin entry reached GAM')
    checkpoint(page, row, 'configured-zero-at-margin')
    clamp(page, False)
    until(page, lambda: len(peer_entries(row)) == 1, 'Configured refusal failed to recover without another scroll')
    advance(page, 500)
    check(current_peer(page)['object'] == first['object'] and geometry(page)['hostToken'] == first_host
          and len(peer_entries(row)) == 1, 'Configured width restoration replaced ownership or duplicated an initial')
    checkpoint(page, row, 'configured-first-request')

    boundary = len(state(page)['gamCalls'])
    page.evaluate("""() => {
      __qa341.phase='configured-replacement-zero';
      const old=__qa3413DOM.host(),next=document.createElement('div');
      next.id=old.id;next.className=old.className;next.dataset.qaRedraw='true';
      for(const key of ['width','min-width','max-width'])next.style.setProperty(key,'0px','important');
      old.replaceWith(next);
    }""")
    until(page, lambda: not current_peer(page) or current_peer(page)['object'] != first['object'],
          'Configured same-ID replacement retained its retired GPT object')
    advance(page, 500)
    check(geometry(page)['hostToken'] != first_host and geometry(page)['width'] == 0
          and len(peer_entries(row)) == 1, 'Zero-width replacement requested or retained the detached authored host')
    checkpoint(page, row, 'configured-replacement-zero')
    clamp(page, False)
    until(page, lambda: len(peer_entries(row)) == 2, 'Configured same-ID replacement did not get its own initial')
    advance(page, 500)
    redrawn = current_peer(page)
    check(redrawn['object'] != first['object'] and len(peer_entries(row)) == 2, 'Configured replacement reused a retired slot or duplicated its initial')
    common.assert_retired(page, boundary, {first['object']}, check)
    checkpoint(page, row, 'configured-replacement-request')

    page.evaluate("""() => {
      __qa341.phase='configured-hidden-duplicate';
      const current=__qa3413DOM.host(),hidden=document.createElement('div');
      hidden.id=current.id;hidden.className='wrapperAd';hidden.style.display='none';current.after(hidden);
    }""")
    until(page, lambda: bool(current_peer(page)) and current_peer(page)['object'] != redrawn['object'],
          'Configured duplicate arrival did not migrate the inherited direct GPT host')
    until(page, lambda: len(peer_entries(row)) == 3, 'Configured duplicate migration did not get one current initial')
    advance(page, 500)
    final = current_peer(page)
    dom = common.peer_dom(page)
    check(final['hostToken'] == redrawn['hostToken'] and dom['ownerVisible'] and dom['isChild']
          and dom['nativeMatchCount'] == 1 and len(dom['hosts']) == 2 and sum(h['visible'] for h in dom['hosts']) == 1,
          'Configured duplicate migration lost the one visible authored owner or unique native child')
    check(len(peer_entries(row)) == 3 and len(primary_entries(row)) == 1, 'Configured recovery duplicated current or healthy initial requests')
    common.assert_retired(page, boundary, {first['object'], redrawn['object']}, check, after=1)
    checkpoint(page, row, 'configured-hidden-duplicate')
    common.compare_counters(row['checkpoints']['configured-first-request']['state'], state(page), 2, check)
    check_no_demand(page, row, artifact, check)
