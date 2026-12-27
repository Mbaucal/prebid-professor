"""Bounded native setup scheduling only; never supplies GPT, SDK or ad results."""


def settle_initial_native(read, advance_clock, settle_io, *, polls=500):
    """Keep async startup IO separate from the paused late-response boundary.

    At most 2 s virtual time is spent reaching the real GPT command queue. The
    original 5 s initial window then runs with real IO yields. Completion may
    settle while paused, but cannot create or excuse a second initial auction.
    Callbacks only read observations, run the existing clock and yield real IO.
    """
    if not isinstance(polls, int) or isinstance(polls, bool) or not 1 <= polls <= 500:
        raise ValueError('Use the bounded native setup poll budget')
    receipt = {'gptVirtualMs': 0, 'initialWindowMs': 0, 'gptPolls': 0, 'completionPolls': 0}

    def snapshot():
        value = read()
        for name in ('auctions', 'calls', 'ends', 'gamCalls', 'wireRequests'):
            count = value.get(name)
            if type(count) is not int or count < 0:
                raise AssertionError('Invalid native initial observation: ' + name)
            if count > 1:
                raise AssertionError('Repeated native initial work before late boundary: ' + name)
        if value.get('errors') != 0:
            raise AssertionError('Native startup reported errors')
        return value

    def gpt_ready(value):
        return value.get('gptReady') is True and value.get('gptObserverReady') is True

    for attempt in range(polls):
        value = snapshot()
        receipt['gptPolls'] = attempt + 1
        if gpt_ready(value):
            break
        if receipt['gptVirtualMs'] < 2000:
            advance_clock(10)
            receipt['gptVirtualMs'] += 10
        settle_io(10)
    else:
        raise AssertionError('Native GPT setup did not become ready within its bounded setup budget: ' + str(value))

    # Preserve the full pre-existing 5000 ms initial window. Browser resource
    # callbacks run on real IO, independently from Playwright's paused clock.
    for _ in range(100):
        advance_clock(50)
        receipt['initialWindowMs'] += 50
        settle_io(10)
        snapshot()
    for attempt in range(polls):
        value = snapshot()
        receipt['completionPolls'] = attempt + 1
        if (gpt_ready(value) and value.get('sdkObserverReady') is True
                and value.get('sdkStatus') == 'ready' and value.get('sdkRequests') == 1
                and value.get('consentReady') is True and value.get('cacheStatus') == 'active'
                and all(value[name] == 1 for name in ('auctions', 'calls', 'ends', 'gamCalls', 'wireRequests'))):
            return {**receipt, 'settled': value}
        settle_io(10)
    raise AssertionError('Native initial auction/cache did not settle within its bounded setup budget: ' + str(value))
