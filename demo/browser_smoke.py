"""Playwright acceptance test against a running demo (no mocked responses).

Install Playwright and Chromium separately from the demo server's dependencies.
Run: python -m demo.browser_smoke --url http://127.0.0.1:8080
"""

import argparse
import json
from hashlib import sha256
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def answer_for(page, variant):
    option = page.get_by_role('button', name=variant, exact=True)
    option.focus()
    option.press('Enter')
    expect(option).to_have_attribute('aria-pressed', 'true')
    expect(page.locator('#answer')).to_be_hidden()
    reveal = page.get_by_role('button', name='Reveal reference answer')
    reveal.focus()
    reveal.press('Space')
    expect(page.locator('#answer')).to_be_visible()
    return page.locator('#answer-value').inner_text()


def asset_fingerprints(page):
    fingerprints = {}
    for variant in ('Base', 'Critical flip', 'Nuisance keep', 'Occluded'):
        page.get_by_role('button', name=variant, exact=True).click()
        values = []
        for image in ('camera', 'blueprint'):
            rendered = page.locator(f'#{image}')
            expect(rendered).to_have_js_property('naturalWidth', 1024)
            source = rendered.get_attribute('src')
            values.append(sha256(source.encode()).hexdigest())
        fingerprints[variant] = tuple(values)
    return fingerprints


def assert_no_overflow(page):
    assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')


def run_smoke(url, screenshots):
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        page = browser.new_page(viewport={'width': 1360, 'height': 1000}, color_scheme='light')
        page_errors = []
        page.on('pageerror', lambda error: page_errors.append(str(error)))
        assert page.request.get(f'{url}/health').ok
        assert page.goto(url).ok
        status = page.get_by_role('status')
        seed = page.get_by_role('spinbutton', name='Scene seed')
        generate = page.get_by_role('button', name='Generate & verify')
        expect(page.get_by_text('No scenes loaded')).to_be_visible()
        expect(seed).to_have_value('42')
        seed.fill('1000000')
        seed.press('Enter')
        expect(page.get_by_role('alert')).to_contain_text('0 to 999999')
        expect(seed).to_be_focused()
        expect(page.get_by_text('No scenes loaded')).to_be_visible()
        seed.fill('42')
        with page.expect_response('**/api/run', timeout=90_000) as first_run:
            seed.press('Enter')
            expect(status).to_contain_text('Generating and verifying')
        assert first_run.value.ok
        expect(status).to_have_text('Seed 42 · 4 cases · Verification passed')
        expect(page.locator('#gates dt')).to_have_count(7)
        baseline = asset_fingerprints(page)
        base_answer = answer_for(page, 'Base')
        assert answer_for(page, 'Critical flip') != base_answer
        assert answer_for(page, 'Nuisance keep') == base_answer
        assert answer_for(page, 'Occluded') == 'CANNOT_DETERMINE'
        comparison = page.locator('#live-comparison')
        comparison.locator('summary').click()
        cards = comparison.locator('figure')
        expect(cards).to_have_count(4)
        expect(cards.locator('figcaption span')).to_have_count(0)
        comparison.get_by_role('button', name='Reveal comparison answers').click()
        expect(cards.locator('figcaption span')).to_have_text([base_answer,
            'B' if base_answer == 'A' else 'A', base_answer, 'CANNOT_DETERMINE'])
        comparison.get_by_label('Observation').select_option('blueprint')
        assert cards.nth(0).locator('img').get_attribute('src') == cards.nth(2).locator('img').get_attribute('src')
        if screenshots:
            comparison.screenshot(path=screenshots / 'live-comparison.png')
        comparison.locator('summary').click()
        measurements = page.locator('#measurements-panel')
        measurements.locator('summary').click()
        expect(measurements.locator('#visible-pixels tr')).to_have_count(2)
        expect(measurements.locator('#visible-pixels tr td:first-of-type')).to_have_text(['0', '0'])
        page.get_by_role('button', name='Base', exact=True).click()
        expect(measurements.locator('#optical-margins dd').first).to_contain_text('mm')
        assert_no_overflow(page)
        if screenshots:
            page.evaluate('window.scrollTo(0, 0)')
            page.screenshot(path=screenshots / 'proof-demo-desktop.png', full_page=True)

        with page.expect_response('**/api/run', timeout=90_000) as rerun:
            generate.click()
            expect(status).to_contain_text('Regenerating and verifying')
        assert rerun.value.ok
        expect(status).to_have_text('Seed 42 · 4 cases · Verification passed')
        assert asset_fingerprints(page) == baseline
        expect(page.locator('#answer')).to_be_hidden()

        # An unapplied seed edit must not change which loaded pack the audit uses.
        seed.fill('43')
        audit = page.get_by_role('button', name='Run corruption audit')
        with page.expect_response('**/api/run', timeout=90_000) as audited:
            audit.click()
            expect(status).to_contain_text('Replaying and auditing seed 42')
        assert audited.value.ok
        expect(status).to_have_text('Seed 42 · 4 cases · Verification and audit passed')
        expect(page.locator('#mutation-summary')).to_contain_text('20 of 20 executed corruptions detected (20 registered)')
        expect(page.get_by_role('button', name='Occluded', exact=True)).to_have_attribute('aria-pressed', 'true')
        page.get_by_text('Registered corruptions', exact=True).click()
        expect(page.locator('#mutation-rows li')).to_have_count(20)
        with page.expect_download() as exported:
            page.get_by_role('button', name='Download verification JSON').click()
        assert exported.value.suggested_filename == 'physiologic-seed-42.json'
        report = json.loads(exported.value.path().read_text())
        assert report['seed'] == 42 and report['mutation']['killed'] == 20
        assert len(report['cases']) == 4 and 'camera' not in report['cases'][0]

        page.set_viewport_size({'width': 390, 'height': 844})
        page.emulate_media(color_scheme='dark')
        assert_no_overflow(page)
        assert answer_for(page, 'Occluded') == 'CANNOT_DETERMINE'
        zoom = page.get_by_role('button', name='View blueprint full size')
        zoom.focus()
        zoom.press('Enter')
        dialog = page.get_by_role('dialog', name='Blueprint')
        expect(dialog).to_be_visible()
        scroll = dialog.get_by_role('region', name='Full-size observation image')
        assert scroll.evaluate('(region) => region.scrollWidth > region.clientWidth')
        expect(dialog.get_by_role('button', name='Close')).to_be_focused()
        page.keyboard.press('Escape')
        expect(dialog).to_be_hidden()
        expect(zoom).to_be_focused()
        page.get_by_text('Registered corruptions', exact=True).click()
        if screenshots:
            page.evaluate('window.scrollTo(0, 0)')
            page.screenshot(path=screenshots / 'proof-demo-mobile.png', full_page=True)
        assert not page_errors, page_errors
        browser.close()
    print('Browser smoke passed: validation, keyboard controls, four cases, replay, mutation audit, desktop and mobile.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url', default='http://127.0.0.1:8080')
    parser.add_argument('--screenshots', type=Path, help='Optional local output directory for desktop and mobile PNGs.')
    args = parser.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    run_smoke(args.url.rstrip('/'), args.screenshots)


if __name__ == '__main__':
    main()
