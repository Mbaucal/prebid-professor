"""Run the generated local native self-test in CI's installed Chromium.

Usage: python3 scripts/verify-runtime337-selftest.py .generated/runtime337-native-selftest/index.html
No downloads, publisher URLs, ad libraries or live ad requests are involved.
"""
import argparse
import functools
import http.server
import json
import os
import pathlib
import threading
from playwright.sync_api import sync_playwright


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("html", type=pathlib.Path)
    parser.add_argument("--timeout-ms", type=int, default=180000)
    args = parser.parse_args()
    target = args.html.resolve()
    if not target.is_file():
        raise SystemExit("Build the self-test HTML first: node scripts/verify-runtime337-selftest.mjs")

    class Handler(http.server.SimpleHTTPRequestHandler):
        def log_message(self, format, *values):
            pass

    handler = functools.partial(Handler, directory=str(target.parent))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    origin = "http://127.0.0.1:" + str(server.server_address[1])
    external = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True, executable_path=os.environ.get("CHROMIUM_PATH"),
                                        args=["--no-sandbox", "--disable-dev-shm-usage"])
            page = browser.new_page(viewport={"width": 1440, "height": 1000})

            def route(request):
                if request.request.url.startswith(origin + "/"):
                    request.continue_()
                else:
                    external.append(request.request.url)
                    request.abort()

            page.route("**/*", route)
            page.goto(origin + "/" + target.name, wait_until="domcontentloaded")
            page.locator("#run").click()
            page.wait_for_function("() => ['PASSED','FAILED'].includes(window.__nativeQaResult?.state)", timeout=args.timeout_ms)
            report = json.loads(page.locator("#results").inner_text())
            report["browser"] = browser.version
            report["externalRequests"] = external
            (target.parent / "native-selftest-report.json").write_text(json.dumps(report, indent=2) + "\n")
            print(json.dumps(report, indent=2))
            browser.close()
            assert report["state"] == "PASSED", "Native self-test returned failures"
            assert report["expected"] == 22 and report["passed"] == 22 and report["failed"] == 0
            assert len(report["checks"]) == 22 and all(row["result"] == "PASS" for row in report["checks"])
            assert external == [], "Fixture attempted external network requests"
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    main()
