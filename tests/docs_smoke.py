"""Check the published guide under the same URL prefix as the viewer."""
import asyncio
import json
from pathlib import Path
import os
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit, unquote
from playwright.async_api import async_playwright, expect

URL = os.environ.get('VIEWER_URL', 'http://127.0.0.1:4181/PhaseSmith-Viewer').rstrip('/')
DOCS = URL + '/docs/'
VERSION = json.loads((Path(__file__).resolve().parents[1] / 'package.json').read_text())['version']


class PageLinks(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.links, self.images, self.ids = [], [], set()
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if 'id' in attrs:
            self.ids.add(attrs['id'])
        if tag == 'a' and attrs.get('href'):
            self.links.append(attrs['href'])
        if tag in ('img', 'image'):
            source = attrs.get('src') or attrs.get('href') or attrs.get('xlink:href')
            if source:
                self.images.append(source)


async def main():
    async with async_playwright() as p:
        options = {'args': ['--enable-unsafe-swiftshader']}
        if os.environ.get('CI'):
            options['args'] += ['--use-gl=angle', '--use-angle=swiftshader-webgl']
        if os.environ.get('BROWSER_CHANNEL'):
            options['channel'] = os.environ['BROWSER_CHANNEL']
        browser = await p.chromium.launch(**options)
        context = await browser.new_context(viewport={'width':1280, 'height':800})
        errors = []
        context.on('page', lambda page: page.on('pageerror', lambda error: errors.append(str(error))))
        page = await context.new_page()
        await page.goto(DOCS)
        await expect(page.locator('h1')).to_contain_text('PhaseSmith Viewer user guide')

        await expect(page.locator('main')).to_contain_text(f'PhaseSmith Viewer {VERSION}')
        nav_viewer = page.get_by_role('link', name='Open viewer ↗', exact=True).first
        assert await nav_viewer.evaluate('a => a.href') == URL + '/'
        example = await context.new_page()
        await example.goto(DOCS + 'getting-started.html')
        async with context.expect_page() as opened:
            await example.get_by_role('link', name='Open forsterite in the viewer').click()
        crystal = await opened.value
        await expect(crystal).to_have_url(URL + '/?example=forsterite')
        await crystal.wait_for_function('window.viewerDiagnostics?.().coordination.polyhedronCount === 12')
        await crystal.locator('#file-menu-button').click()
        await expect(crystal.locator('#viewer-version')).to_have_text(f'PhaseSmith Viewer {VERSION}')
        await crystal.close()
        await example.close()

        # Crawl actual output links, including anchors and image assets. This
        # catches repository-prefix errors that a root-path preview can hide.
        pending, parsed = [DOCS], {}
        while pending:
            address = pending.pop()
            if address in parsed:
                continue
            response = await context.request.get(address)
            assert response.ok, (address, response.status)
            doc = parsed[address] = PageLinks(await response.text())
            for src in doc.images:
                asset = urljoin(address, src)
                if urlsplit(asset).netloc == urlsplit(DOCS).netloc:
                    response = await context.request.get(asset)
                    assert response.ok, (asset, response.status)
            for href in doc.links:
                target = urljoin(address, href).split('#')[0]
                if target.startswith(DOCS) and (target.endswith('.html') or target.endswith('/')):
                    pending.append(target)
        assert len(parsed) >= 14, len(parsed)
        for address, doc in parsed.items():
            for href in doc.links:
                target = urljoin(address, href)
                path, _, anchor = target.partition('#')
                if path in parsed and anchor:
                    assert unquote(anchor) in parsed[path].ids, (address, target)

        await page.wait_for_load_state('networkidle')
        await page.get_by_role('button', name='Search', exact=True).click()
        await page.locator('#localsearch-input').fill('occupancy')
        result = page.locator('#localsearch-list').get_by_role('link').filter(has_text='Scientific conventions').first
        await expect(result).to_be_visible()
        await result.click()
        await expect(page).to_have_url(DOCS + 'science.html#diffraction')
        await page.reload()
        await expect(page.locator('h1')).to_contain_text('Scientific conventions')
        await page.goto(DOCS + 'getting-started.html')
        await page.wait_for_load_state('networkidle')
        toolbar = page.get_by_role('img', name='The measurement toolbar, with leader lines labeling the actual Info i, Distance double arrow, Angle angle symbol, and Clear cross buttons.', exact=True)
        await expect(toolbar.locator('text')).to_have_text(['Info', 'Distance', 'Angle', 'Clear'])
        await expect(toolbar.locator('[data-theme=light]')).to_be_visible()
        await expect(toolbar.locator('[data-theme=dark]')).to_be_hidden()
        await page.get_by_role('switch').click()
        await expect(toolbar.locator('[data-theme=dark]')).to_be_visible()
        await expect(toolbar.locator('[data-theme=light]')).to_be_hidden()
        await page.emulate_media(media='print')
        await expect(toolbar.locator('[data-theme=light]')).to_be_visible()
        await expect(toolbar.locator('[data-theme=dark]')).to_be_hidden()
        await page.emulate_media(media='screen')

        # Worked-example checkpoints use lazy images. Verify that an image
        # deep in the page loads on arrival and follows manual theme changes.
        await page.goto(DOCS + 'tutorials.html#_3-broaden-the-pattern-and-export-the-lines')
        checkpoint = page.locator('.viewer-figure').filter(has=page.locator('img[src$="tutorial-powder-broadened-dark.png"]'))
        await checkpoint.scroll_into_view_if_needed()
        dark_image = checkpoint.locator('img[data-theme=dark]')
        light_image = checkpoint.locator('img[data-theme=light]')
        await expect(dark_image).to_be_visible()
        await expect(light_image).to_be_hidden()
        await expect(dark_image).to_have_js_property('complete', True)
        assert await dark_image.evaluate('img => img.naturalWidth > 0')
        await page.get_by_role('switch').click()
        await expect(light_image).to_be_visible()
        await expect(dark_image).to_be_hidden()
        await expect(light_image).to_have_js_property('complete', True)
        assert await light_image.evaluate('img => img.naturalWidth > 0')
        await checkpoint.get_by_role('link').filter(visible=True).click()
        await expect(page).to_have_url(DOCS + 'images/tutorial-powder-broadened-light.png')
        await page.go_back()

        await page.set_viewport_size({'width':390, 'height':844})
        await checkpoint.scroll_into_view_if_needed()
        await expect(light_image).to_be_in_viewport()
        assert not await page.evaluate('document.documentElement.scrollWidth > innerWidth'), 'Tutorial mobile overflow'
        await page.goto(DOCS)
        await page.get_by_role('button', name='Menu', exact=True).click()
        await page.locator('#VPSidebarNav').get_by_role('link', name='Your first structure', exact=True).click()
        await expect(page.locator('h1')).to_contain_text('Your first structure')
        assert not await page.evaluate('document.documentElement.scrollWidth > innerWidth'), 'Mobile overflow'
        await page.wait_for_load_state('networkidle')
        await page.get_by_role('button', name='Search', exact=True).click()
        await expect(page.locator('#localsearch-input')).to_be_visible()
        await page.keyboard.press('Escape')

        # The mobile launcher must expose a working Help link without moving
        # the model or losing the current scene to documentation navigation.
        await page.goto(URL + '/')
        await page.wait_for_function('window.viewerDiagnostics?.().atoms.length > 0')
        await page.locator('#file-menu-button').click()
        await expect(page.locator('#viewer-version')).to_be_in_viewport()
        await page.keyboard.press('Escape')
        await page.locator('#tools-menu').click()
        help_link = page.get_by_role('link', name='Help, user guide and Impressum (opens in a new tab)', exact=True)
        await help_link.scroll_into_view_if_needed()
        await expect(help_link).to_be_in_viewport()
        async with context.expect_page() as popup:
            await help_link.click()
        guide = await popup.value
        await expect(guide).to_have_url(DOCS)
        await expect(guide.locator('h1')).to_contain_text('PhaseSmith Viewer user guide')
        await guide.locator('main a[href="#impressum"]').first.click()
        await expect(guide.locator('address')).to_contain_text('Hermann-Herder-Straße 5')
        await guide.close()

        # Context-aware Diffraction ? button (#xrd-help) must resolve to an existing guide page & anchor.
        await page.set_viewport_size({'width': 1280, 'height': 800})
        await page.click('#mode-diffraction')
        for probe in ('xray', 'neutron', 'electron'):
            await page.select_option('#radiation-probe', probe)
            for tab in ('#xrd-tab-powder', '#xrd-tab-reflection', '#xrd-tab-detector'):
                await page.click(tab)
                href = await page.locator('#xrd-help').get_attribute('href')
                target = urljoin(URL + '/', href)
                target_path, _, target_anchor = target.partition('#')
                assert target_path in parsed, f'Missing #xrd-help target page: {target}'
                assert unquote(target_anchor) in parsed[target_path].ids, f'Missing #xrd-help anchor: {target}'
        assert not errors, errors
        print(f'Documentation: {len(parsed)} pages, anchors, images, search, mobile navigation, screenshot themes, print and viewer Help passed')
        await browser.close()


if __name__ == '__main__':
    asyncio.run(main())
