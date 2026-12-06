"""Exercise the actual showcase, snapshot and renderer in Chromium.

Install Playwright and Chromium separately from the server runtime.
Run: python -m demo.showcase_smoke --url http://127.0.0.1:8080
"""

import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def chapter(page, slug, keyboard=False):
    link = page.get_by_role('navigation', name='Showcase chapters').locator(f'a[href="#{slug}"]')
    if keyboard:
        link.focus()
        link.press('Enter')
    else:
        link.click()
    expect(link).to_have_attribute('aria-current', 'location')
    section = page.locator(f'#{slug}')
    expect(section).to_be_visible()
    if keyboard:
        expect(section.get_by_role('heading', level=2)).to_be_focused()
    no_overflow(page)
    return section


def no_overflow(page):
    assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')


def verify_image(page, selector):
    page.wait_for_function('(s) => document.querySelector(s)?.naturalWidth > 0', arg=selector)


def run_smoke(url, screenshots):
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        page = browser.new_page(viewport={'width': 1380, 'height': 970}, color_scheme='light')
        page_errors = []
        failed_responses = []
        page.on('pageerror', lambda error: page_errors.append(str(error)))
        page.on('response', lambda response: failed_responses.append(response.url) if not response.ok else None)
        assert page.goto(f'{url}/showcase').ok
        expect(page.get_by_role('navigation', name='Showcase chapters').get_by_role('link')).to_have_count(5)
        expect(page.locator('#implementation')).to_be_visible()
        expect(page.locator('#preview-state')).to_have_text('Saved experiment')
        verify_image(page, '#live-images img')
        with page.expect_response('**/api/run', timeout=90_000) as run:
            page.get_by_role('button', name='Run live proof').click()
        assert run.value.ok
        expect(page.locator('#live-status')).to_have_text('Seed 42 passed verification and audit.')
        expect(page.locator('#stage-audit')).to_contain_text('20/20')
        expect(page.locator('#preview-state')).to_have_text('Live')
        verify_image(page, '#live-images img')
        expect(page.get_by_role('link', name='Inspect live cases in Geometry Proof Lab')).to_have_attribute('href', '/')

        accuracy = chapter(page, 'accuracy', keyboard=True)
        expect(accuracy.locator('meter')).to_have_count(5)
        expect(accuracy.locator('#accuracy-scope')).to_contain_text('500')
        expect(accuracy.locator('#stack-finding')).to_contain_text('every stack case')
        accuracy.get_by_text('See accuracy by family and tier', exact=True).click()
        expect(accuracy.get_by_role('table', name='Held-out accuracy by task family').locator('tbody tr')).to_have_count(20)
        expect(accuracy.get_by_role('table', name='Held-out accuracy by difficulty tier').locator('tbody tr')).to_have_count(25)
        accuracy.get_by_text('See accuracy by family and tier', exact=True).click()
        accuracy.get_by_text('See paired differences and intervals', exact=True).click()
        expect(accuracy.get_by_role('table', name='Paired accuracy differences (percentage points)')).to_be_visible()
        accuracy.get_by_text('See paired differences and intervals', exact=True).click()
        accuracy.get_by_text('See released proof gate counts', exact=True).click()
        expect(accuracy.get_by_role('table', name='Proof checker · 40 released cases').locator('tbody tr')).to_have_count(7)
        accuracy.get_by_text('See released proof gate counts', exact=True).click()
        if screenshots:
            page.evaluate('window.scrollTo(0, 0)')
            page.screenshot(path=screenshots / 'showcase-desktop.png', full_page=True)

        variation = chapter(page, 'variation')
        expect(variation.locator('#gallery-picker button')).to_have_count(20)
        expect(variation.locator('#proof-picker button')).to_have_count(7)
        variation.locator('#gallery-picker button').last.click()
        expect(variation.locator('#gallery-sample h4')).to_contain_text('Tier 5')
        verify_image(page, '#gallery-sample img')
        variation.get_by_role('button', name='World height under occlusion · Occluded').click()
        verify_image(page, '#proof-sample img')
        variation.get_by_text('Reveal saved reference answer', exact=True).click()
        expect(variation.get_by_text('CANNOT_DETERMINE', exact=True)).to_be_visible()
        expect(chapter(page, 'engineering').locator('.pipeline li')).to_have_count(4)
        impact = chapter(page, 'impact')
        expect(impact.locator('#pilots table')).to_have_count(2)
        expect(impact.get_by_text('Not yet verified', exact=True)).to_have_count(3)

        page.set_viewport_size({'width': 390, 'height': 844})
        page.emulate_media(color_scheme='dark')
        accuracy = chapter(page, 'accuracy', keyboard=True)
        expect(accuracy.locator('meter')).to_have_count(5)
        no_overflow(page)
        if screenshots:
            page.evaluate('window.scrollTo(0, 0)')
            page.screenshot(path=screenshots / 'showcase-mobile.png', full_page=True)
        assert not page_errors, page_errors
        assert not failed_responses, failed_responses
        browser.close()
    print('Showcase smoke passed: live proof, five rubric chapters, saved evidence, keyboard navigation and mobile layout.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url', default='http://127.0.0.1:8080')
    parser.add_argument('--screenshots', type=Path)
    args = parser.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    run_smoke(args.url.rstrip('/'), args.screenshots)


if __name__ == '__main__':
    main()
