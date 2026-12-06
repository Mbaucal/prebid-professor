"""Explicit 3.28 selection and saved GAM-only ZIP in the real MAIN components.

The browser talks only to main-revenue-browser-fixture.mjs: authenticated local
Worker, isolated SQLite and in-memory R2. No publisher or hosted API is used.
"""
import argparse
import base64
import hashlib
import json
import os
import re
import subprocess
import zipfile
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parent.parent
ORIGIN = "https://main-revenue.fixture.invalid"
BASE = "/api/publishers/main-site"
VERSION = "3.28.0"
REQUIRED_FILES = {
    "README.txt", "ads.js", "ads.min.js", "config.json", "div-export.csv",
    "implementation.html", "manifest.json", "min-height.css", "sticky.css",
    "gam-reporting.json", "deals-plan.json",
}


def selected_fit(select):
    """Check the closed native select in the actual rendered font."""
    return select.evaluate("""el => {
      const style = getComputedStyle(el);
      const context = document.createElement('canvas').getContext('2d');
      context.font = style.font;
      const text = el.options[el.selectedIndex].textContent.trim();
      const textWidth = Math.ceil(context.measureText(text).width);
      const room = el.clientWidth - parseFloat(style.paddingLeft)
        - parseFloat(style.paddingRight) - 24;
      return {text, textWidth, room, fits: textWidth <= room};
    }""")


def check_viewport(browser, width, out):
    errors, requests, fits = [], [], []
    held = []
    state = {"hold_first_save": True, "initial_settings": None}
    log = (out / f"fixture-{width}.log").open("w")
    process = subprocess.Popen([
        "node", "--experimental-strip-types", "--experimental-loader",
        "./tests/support/ts-extension-loader.mjs",
        "scripts/main-revenue-browser-fixture.mjs", "--script-setup=new",
    ], cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log, text=True)
    page = None

    def send(path, method="GET", body=None):
        process.stdin.write(json.dumps({"path": path, "method": method, "body": body}) + "\n")
        process.stdin.flush()
        line = process.stdout.readline()
        assert line, f"Local fixture stopped; inspect fixture-{width}.log"
        result = json.loads(line)
        assert "error" not in result, result
        return result

    def data(path):
        result = send(path)
        value = json.loads(base64.b64decode(result["body"]))
        assert result["status"] == 200, value
        return value

    def route(intercept):
        request = intercept.request
        url = urlsplit(request.url)
        if url.scheme != "https" or url.netloc != "main-revenue.fixture.invalid":
            errors.append("Unexpected external request: " + request.url)
            intercept.abort()
            return
        entry = {"path": url.path, "method": request.method,
                 "body": json.loads(request.post_data) if request.post_data else None}
        requests.append(entry)
        if (state["hold_first_save"] and request.method == "POST"
                and url.path == BASE + "/builtin-site-settings"):
            # Do not invoke the Worker: the injected failure happens before any write.
            state["hold_first_save"] = False
            entry["status"] = 503
            entry["injectedBeforeWrite"] = True
            held.append(intercept)
            return
        result = send(url.path + ("?" + url.query if url.query else ""),
                      request.method, request.post_data)
        entry["status"] = result["status"]
        if request.method == "GET" and url.path == BASE + "/builtin-site-settings":
            if state["initial_settings"] is None:
                state["initial_settings"] = json.loads(base64.b64decode(result["body"]))
        intercept.fulfill(status=result["status"], headers=result["headers"],
                          body=base64.b64decode(result["body"]))

    def screen(name):
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), name
        page.screenshot(path=str(out / f"{name}-{width}.png"), full_page=True)

    def fit(select, name):
        result = {"state": name, **selected_fit(select)}
        fits.append(result)
        assert result["fits"], result

    def choose(select):
        options = select.locator("option").evaluate_all("""items => items.map(item =>
          ({label: item.textContent.trim(), value: item.value}))""")
        matches = [option for option in options if option["label"].split(" · ")[0] == VERSION]
        assert len(matches) == 1, options
        select.select_option(matches[0]["value"])
        panel.get_by_role("radio", name="GAM / AdX only", exact=False).check()
        return matches[0]

    try:
        ready = json.loads(process.stdout.readline())
        assert ready["ready"] and ready["siteId"] == "main-site", ready
        page = browser.new_page(viewport={"width": width, "height": 900}, accept_downloads=True)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.route("**/*", route)
        page.goto(ORIGIN + "/")
        panel = page.get_by_role("region", name="Script setup", exact=True)
        select = panel.get_by_role("combobox", name="Script version", exact=True)
        select.wait_for()
        initial = state["initial_settings"]
        assert initial is not None and initial["selected"] is None, initial
        expected_pin = next(item["pin"] for item in initial["runtimes"] if item["version"] == VERSION)
        assert expected_pin["runtimeVersion"] == VERSION
        assert re.fullmatch("[a-f0-9]{64}", expected_pin["runtimeSha256"])
        assert not select.input_value().startswith(VERSION + ":"), "New version auto-selected"
        assert all(item["method"] == "GET" for item in requests), requests

        selected = choose(select)
        fit(select, "selected")
        screen("selected")
        assert all(item["method"] == "GET" for item in requests), requests
        panel.get_by_role("button", name="Save script setup", exact=True).click()
        saving = panel.get_by_role("button", name="Saving…", exact=True)
        expect(saving).to_be_disabled()
        expect(select).to_be_disabled()
        expect(panel.get_by_role("radio", name="GAM / AdX only", exact=False)).to_be_disabled()
        assert len(held) == 1, "Missing bounded save interception"
        screen("saving")
        held.pop().fulfill(status=503, content_type="application/json",
                           body=json.dumps({"error": "Synthetic save unavailable. Reload and retry."}))
        expect(panel.get_by_role("alert")).to_have_text("Synthetic save unavailable. Reload and retry.")
        expect(select).to_have_value(selected["value"])
        expect(panel.get_by_role("radio", name="GAM / AdX only", exact=False)).to_be_checked()
        expect(panel.get_by_role("button", name="Save script setup", exact=True)).to_be_disabled()
        assert data(BASE + "/builtin-site-settings")["selected"] is None
        screen("save-error-preserves-choice")

        # Existing explicit Reload semantics restore the saved baseline. They do
        # not promise to preserve unsaved edits in this standalone setup editor.
        panel.get_by_role("button", name="Reload script setup", exact=True).click()
        expect(select).to_be_enabled()
        expect(panel.get_by_role("alert")).to_have_count(0)
        assert not select.input_value().startswith(VERSION + ":")
        choose(select)
        panel.get_by_role("button", name="Save script setup", exact=True).click()
        expect(panel.get_by_role("status").filter(has_text="Script setup saved.")).to_be_visible()
        saved = data(BASE + "/builtin-site-settings")
        assert saved["selected"] == expected_pin and saved["enablePrebid"] is False, saved
        fit(select, "saved")
        screen("saved")

        page.reload()
        select.wait_for()
        expect(select).to_have_value(selected["value"])
        expect(panel.get_by_role("radio", name="GAM / AdX only", exact=False)).to_be_checked()
        expect(panel.locator(".script-version-summary")).to_contain_text("Saved version")
        fit(select, "saved-after-reload")
        page.get_by_role("button", name="Generate and releases", exact=True).click()
        releases = page.get_by_role("region", name="Saved packages", exact=True)
        expect(releases.locator(".script-version-summary")).to_contain_text("GAM / AdX only")
        expect(releases.locator(".script-version-summary")).to_contain_text(VERSION)
        releases.get_by_role("button", name="Change script setup", exact=True).click()
        inline = releases.get_by_role("combobox", name="Script version", exact=True)
        expect(inline).to_have_value(selected["value"])
        fit(inline, "saved-inline")
        screen("saved-inline")
        releases.get_by_role("button", name="Cancel setup changes", exact=True).click()
        releases.get_by_label("Version name", exact=True).fill("Synthetic 3.28 GAM-only verification")
        releases.get_by_role("button", name="Generate and save package", exact=True).click()
        expect(releases.get_by_role("status").filter(has_text="Package saved in Releases.")).to_be_visible(timeout=90000)
        screen("package-saved")

        generated = data(BASE + "/builtin-releases")
        assert len(generated["releases"]) == 1 and generated["releases"][0]["status"] == "draft", generated
        release_id = generated["releases"][0]["id"]
        assert re.fullmatch("builtin-release-[a-f0-9]{64}", release_id)
        index = data(BASE + "/builtin-releases/" + release_id + "/index")
        descriptor = index["descriptor"]
        assert descriptor["releaseId"] == release_id and descriptor["siteId"] == "main-site"
        assert {entry["name"] for entry in descriptor["files"]} == REQUIRED_FILES
        writes_before_download = len([item for item in requests if item["method"] != "GET"])
        with page.expect_download() as download:
            releases.get_by_role("button", name="Download saved ZIP", exact=True).click()
        assert download.value.failure() is None
        assert download.value.suggested_filename == release_id + ".zip"
        archive_path = out / f"gam-only-{width}.zip"
        download.value.save_as(archive_path)
        expect(releases.get_by_role("status").filter(has_text="Saved ZIP downloaded.")).to_be_visible()
        with zipfile.ZipFile(archive_path) as archive:
            assert len(archive.namelist()) == len(REQUIRED_FILES)
            assert set(archive.namelist()) == REQUIRED_FILES
            files = {name: archive.read(name) for name in archive.namelist()}
        for entry in descriptor["files"]:
            raw = files[entry["name"]]
            assert len(raw) == entry["byteSize"]
            assert hashlib.sha256(raw).hexdigest() == entry["sha256"], entry["name"]
        manifest = json.loads(files["manifest.json"])
        config = json.loads(files["config.json"])
        assert manifest["runtime"] == config["runtime"] == expected_pin
        assert manifest["siteId"] == config["siteId"] == "main-site"
        assert manifest["releaseId"] == manifest["version"] == release_id
        assert manifest["kind"] == "builtin-runtime-release" and manifest["completeRelease"] is True
        assert manifest["prebidBuild"] is None and config["prebidBuild"] is None
        assert config["options"]["enablePrebid"] is False
        assert "prebid.js" not in files["implementation.html"].decode()
        assert set(manifest["files"]) == REQUIRED_FILES - {"manifest.json"}
        for name, entry in manifest["files"].items():
            assert hashlib.sha256(files[name]).hexdigest() == entry["sha256"]
            assert len(files[name]) == entry["byteSize"]
        assert len([item for item in requests if item["method"] != "GET"]) == writes_before_download
        writes = [item for item in requests if item["method"] != "GET"]
        assert len(writes) == 3, writes  # rejected setup, saved setup, generated draft
        assert [item["body"]["action"] for item in writes] == ["setup", "setup", "generate"], writes
        assert writes[0]["injectedBeforeWrite"] is True
        assert all(item["body"]["runtime"] == expected_pin and item["body"]["enablePrebid"] is False
                   for item in writes[:2]), writes
        assert not any(item["path"].startswith("/test-api/") for item in requests)
        assert not errors, errors
        screen("zip-downloaded")
        return {
            "viewport": width, "scope": "Actual MAIN components and local authenticated Worker/SQLite/R2",
            "explicitSelectionOnly": True, "saveLoadingState": True,
            "save503BeforeWritePreservesChoice": True,
            "explicitReloadRestoresSavedBaseline": True,
            "reselectAndSaveRecovery": True, "savedPinPersistsOnReload": True,
            "gamOnlySavedZip": True, "zipFileHashesVerified": True,
            "noPublishOrCollectorActions": True,
            "runtime": expected_pin, "zipSha256": hashlib.sha256(archive_path.read_bytes()).hexdigest(),
            "fileInventory": sorted(REQUIRED_FILES), "selectFits": fits, "requests": requests,
        }
    except Exception:
        if page is not None:
            page.screenshot(path=str(out / f"failure-{width}.png"), full_page=True)
        raise
    finally:
        for intercept in held:
            intercept.abort()
        if page is not None:
            page.close()
        if process.stdin:
            process.stdin.close()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.terminate()
            process.wait(timeout=10)
        log.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / ".generated/runtime328-ui")
    args = parser.parse_args()
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    results = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True,
            executable_path=os.environ.get("CHROMIUM_PATH"), args=["--no-sandbox"])
        try:
            for width in [1440, 390]:
                results.append(check_viewport(browser, width, out))
                print("PASS 3.28 explicit setup and saved GAM-only ZIP", width, flush=True)
        finally:
            browser.close()
    (out / "results.json").write_text(json.dumps(results, indent=2) + "\n")


if __name__ == "__main__":
    main()
