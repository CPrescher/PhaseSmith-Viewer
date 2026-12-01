"""Linked reflection, detector, and powder views through their public controls."""

import asyncio
import base64
import os
import math
import json
import struct
from pathlib import Path
from smoke import HERE, URL, choose_tool, reveal_control
from playwright.async_api import async_playwright


async def check(browser, width, height):
    page = await browser.new_page(
        viewport={"width": width, "height": height}, has_touch=width < 500
    )
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    await page.goto(URL)
    await page.wait_for_function("window.viewerDiagnostics?.().block")
    await page.locator("#file").set_input_files(
        HERE.parent / "public/structures/periclase.cif"
    )
    await page.wait_for_function("window.viewerDiagnostics().block==='1000053'")
    await choose_tool(page, "#mode-diffraction")
    if width > 500:
        await page.wait_for_selector(
            "#powder-chart .analysis-stick", state="attached"
        )
    await page.click("#xrd-tab-reflection")
    await page.fill("#reflection-hkl", "2 0 0")
    await reveal_control(page, "#reflection-detector")
    await page.click("#reflection-detector")
    assert await page.is_visible("#detector-window")
    assert not await page.is_visible("#reflection-explorer")
    assert await page.input_value("#detector-spots") == "2 0 0"
    print(width, await page.inner_text("#detector-detail"), flush=True)
    if width > 500:
        assert "(2 0 0)" in await page.inner_text("#active-hkl-label")

    async def check_starting_beam():
        beam = page.locator("#detector-ewald line.incident").first
        dx, dy = await beam.evaluate("""e => [
            e.x2.baseVal.value - e.x1.baseVal.value,
            e.y2.baseVal.value - e.y1.baseVal.value
        ]""")
        assert dx > 1 and abs(dy) < 1e-6, (dx, dy)

    nodes = page.locator("#detector-ewald .lattice-node")
    radii = lambda: nodes.evaluate_all("els => els.map(e => e.r.baseVal.value)")
    # Resizing the phone dialog replaces the SVG nodes. Read the computed
    # fill from a currently attached node once the first drawing is ready.
    await page.wait_for_function("""() => {
        const node = document.querySelector('#detector-ewald .lattice-node');
        return node && getComputedStyle(node).fill.includes('ewald-lattice-ball');
    }""")
    normal_radii = await radii()
    assert normal_radii
    initial_spots = await page.locator("#detector-image").inner_html()
    await page.locator("#detector-point-size").fill("200")
    assert all(
        abs(big - 2 * small) < 1e-5
        for big, small in zip(await radii(), normal_radii, strict=True)
    )
    assert initial_spots == await page.locator("#detector-image").inner_html()
    await page.locator("#detector-point-size").fill("100")
    await check_starting_beam()
    # In beam view, outgoing and detector offsets have the same signed azimuth.
    await page.click("#ewald-beam")
    await page.focus("#detector-azimuth")
    for angle in [45, 135, -135, -45]:
        await page.locator("#detector-azimuth").fill(str(angle))
        vectors = await page.evaluate("""() => {
          const ray = document.querySelector('#detector-ewald line.outgoing');
          const sensor = document.querySelector('#detector-image .sensor');
          const hit = document.querySelector('#detector-image .active-spot');
          return [[ray.x2.baseVal.value-ray.x1.baseVal.value,ray.y2.baseVal.value-ray.y1.baseVal.value],
                  [hit.cx.baseVal.value-sensor.cx.baseVal.value,hit.cy.baseVal.value-sensor.cy.baseVal.value]];
        }""")
        ray, spot = vectors
        assert abs(math.atan2(*ray) - math.atan2(*spot)) < 1e-5, vectors
        assert (spot[0] < 0) == (abs(angle) < 90)
        assert (spot[1] < 0) == (angle > 0)
    await page.locator("#detector-azimuth").fill("0")
    await page.click("#ewald-reset")
    await check_starting_beam()
    angle = await page.input_value("#detector-omega")
    # The display and navigation controls must stay put between Bragg crossings.
    await page.evaluate("""() => {
      const selectors = ['#detector-ewald','#detector-image','#detector-prev','#detector-next'];
      window.stepLayout = () => selectors.flatMap(s => {
        const r = document.querySelector(s).getBoundingClientRect();
        return [r.x,r.y,r.width,r.height];
      });
      window.stepBounds = [window.stepLayout()];
    }""")
    await page.check("#detector-animate")
    await page.evaluate("""() => {
      const output = document.querySelector('#detector-omega-value');
      window.stepAngles = new Set();
      window.stepObserver = new MutationObserver(() => { window.stepAngles.add(output.textContent); window.stepBounds.push(window.stepLayout()); });
      window.stepObserver.observe(output, {childList:true});
    }""")
    await page.click("#detector-prev")
    await page.wait_for_function(
        "!document.querySelector('#detector-window').hasAttribute('aria-busy')"
    )
    assert (
        await page.evaluate("window.stepObserver.disconnect(); window.stepAngles.size")
        > 1
    )
    assert await page.evaluate(
        "window.stepBounds.every(b => b.every((v,i) => Math.abs(v-window.stepBounds[0][i]) < 1))"
    )
    await page.uncheck("#detector-animate")
    assert await page.input_value("#detector-omega") != angle
    await page.click("#detector-next")
    assert await page.input_value("#detector-omega") == angle
    await page.locator("#detector-hkl").press("Enter")
    await page.click("#detector-open-options")
    await page.fill("#detector-diameter", "100")
    await page.locator("#detector-diameter").press("Tab")
    assert not await page.locator("#detector-image .active-spot").count()
    await page.fill("#detector-diameter", "200")
    await page.locator("#detector-diameter").press("Tab")
    assert await page.locator("#detector-image .active-spot").count()
    await page.select_option("#detector-outline", "rectangle")
    await page.fill("#detector-width", "100")
    await page.locator("#detector-width").press("Tab")
    assert await page.locator("#detector-image rect.sensor").count()
    assert not await page.locator("#detector-image .active-spot").count()
    await page.select_option("#detector-outline", "circle")
    await page.keyboard.press("Escape")
    assert await page.is_visible("#detector-window") and not await page.is_visible(
        "#detector-options"
    )
    await page.wait_for_function(
        "document.activeElement.id === 'detector-open-options'"
    )
    assert (await page.locator("#detector-go").is_visible()) == (width < 500)
    if width < 500:
        await page.locator("#detector-go").tap()
        assert await page.input_value("#detector-spots") == "2 0 0"
    if width > 500:
        # Drag the workspace's resize grip and verify BOTH drawings occupy the new space.
        win = page.locator("#xrd-workspace")
        box = await win.bounding_box()
        grids = page.locator("#detector-ewald .sphere, #detector-image .sensor")
        sizes = await grids.evaluate_all(
            "els => els.map(e=>e.getBoundingClientRect().width)"
        )
        corner = await win.locator("[data-edge=se]").bounding_box()
        x, y = corner["x"] + corner["width"] / 2, corner["y"] + corner["height"] / 2
        await page.mouse.move(x, y)
        await page.mouse.down()
        await page.mouse.move(x + 65, y + 54, steps=6)
        await page.mouse.up()
        await page.wait_for_function(
            """old => [...document.querySelectorAll('#detector-ewald .sphere,#detector-image .sensor')]
            .every((e,i)=>e.getBoundingClientRect().width>old[i]+15)""",
            arg=sizes,
        )
        # Move the workspace inward so a leftward resize has actual viewport space.
        title = await page.locator("#xrd-head").bounding_box()
        drag_x = title["x"] + title["width"] - 104
        drag_y = title["y"] + 8
        await page.mouse.move(drag_x, drag_y)
        await page.mouse.down()
        await page.mouse.move(drag_x - 40, drag_y, steps=4)
        await page.mouse.up()
        box = await win.bounding_box()
        handle = await page.locator("#xrd-workspace [data-edge=sw]").bounding_box()
        x, y = handle["x"] + 6, handle["y"] + handle["height"] - 6
        await page.mouse.move(x, y)
        await page.mouse.down()
        await page.mouse.move(x - 36, y - 25, steps=4)
        await page.mouse.up()
        resized = await win.bounding_box()
        assert resized["width"] > box["width"] + 30
        assert abs((resized["width"] + resized["x"]) - (box["width"] + box["x"])) < 2
    # Scrub to the 020 crossing on the physical angular scale.
    slider = page.locator("#detector-omega")
    bounds = await slider.bounding_box()
    await slider.click(
        position={
            "x": 8 + (bounds["width"] - 16) * (180 + 21.43) / 360,
            "y": bounds["height"] / 2,
        }
    )
    assert await page.input_value("#detector-spots") == "0 2 0"
    assert await page.input_value("#detector-hkl") == "2 0 0"
    assert (
        await page.locator("#detector-image .detector-spot-label").text_content()
        == "(0 2 0)"
    )
    await page.locator("#detector-hkl").press("Enter")
    await page.focus("#detector-azimuth")
    await page.keyboard.press("End")
    assert await page.input_value("#detector-spots") == "2 0 0"
    await page.click("#detector-ring")
    assert not await page.locator(".powder-ring").count()
    await page.click("#detector-ring")
    await page.click("#detector-explain")
    assert not await page.is_visible("#reflection-error")
    assert await page.input_value("#reflection-hkl") == "2 0 0"
    await page.click("#xrd-tab-detector")
    await page.click("#detector-next")
    assert await page.locator("#detector-image .detector-hit").count()
    if await page.locator('[data-detector-view="image"]').is_visible():
        await page.locator('[data-detector-view="image"]').click()
    await page.locator("#detector-image .detector-hit").first.click()
    if await page.locator('[data-detector-view="ewald"]').is_visible():
        await page.locator('[data-detector-view="ewald"]').click()
    await page.fill("#detector-hkl", "1 0 0")
    await page.locator("#detector-hkl").press("Enter")
    assert "cancels" in await page.inner_text("#detector-status")
    assert not await page.locator(
        "#detector-ewald .outgoing,#detector-ewald .tracked-node,#detector-ewald .spot-label"
    ).count()
    await page.fill("#detector-hkl", "2 0 0")
    await page.locator("#detector-hkl").press("Enter")
    await page.click("#detector-explain")
    await page.fill("#reflection-hkl", "2 2 2")
    await reveal_control(page, "#reflection-detector")
    await page.click("#reflection-detector")
    assert await page.input_value("#detector-spots") == "2 2 2"
    assert float(await page.input_value("#detector-distance")) < 100
    assert await page.locator("#detector-ewald .detector-plane").count() == 1
    camera = lambda: page.evaluate("window.viewerDiagnostics().camera")
    planes = lambda: page.evaluate("window.viewerDiagnostics().lattice.detectorPlane")
    original = await camera()
    await page.focus("#detector-omega")
    await page.keyboard.press("ArrowRight")
    new_spot = await page.input_value("#detector-spots")
    assert new_spot and new_spot != "2 2 2"
    assert await page.input_value("#detector-hkl") == "2 2 2"
    assert await camera() == original and await planes() is None
    assert await page.locator("#detector-inspect-3d").is_visible()
    await page.click("#detector-inspect-3d")
    assert await page.is_visible("#xrd-workspace")
    inspected = await camera()
    assert inspected["position"] != original["position"]
    sphere = page.locator("#detector-ewald")
    axes = sphere.locator(".cell-axis-label")
    assert await axes.all_text_contents() == ["a", "b", "c"]
    axis_positions = lambda: axes.evaluate_all(
        "els => els.map(el => [el.x.baseVal[0].value, el.y.baseVal[0].value])"
    )
    before_axes = await axis_positions()
    near_path = sphere.locator(".sphere-grid.near")
    before_grid = await near_path.get_attribute("d")
    spot_positions = await page.locator("#detector-image").inner_html()
    await sphere.scroll_into_view_if_needed()
    bounds = await sphere.bounding_box()
    x, y = bounds["x"] + bounds["width"] / 2, bounds["y"] + bounds["height"] / 2

    async def point(selector):
        return await sphere.locator(selector).evaluate(
            "e => [e.cx.baseVal.value, e.cy.baseVal.value]"
        )

    origin = await point(".origin")
    assert await sphere.evaluate("s => [s.clientWidth/2, s.clientHeight/2]") == origin
    center = await point(".sphere-center")
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 25, y + 15, steps=4)
    await page.mouse.up()
    assert await near_path.get_attribute("d") != before_grid
    assert await point(".origin") == origin
    assert math.dist(center, await point(".sphere-center")) > 1
    assert await axis_positions() != before_axes
    rotated_grid = await near_path.get_attribute("d")
    r = float(await sphere.locator(".sphere").get_attribute("r"))
    await page.click("#ewald-in")
    assert float(await sphere.locator(".sphere").get_attribute("r")) > r
    assert await point(".origin") == origin
    await page.evaluate("""document.addEventListener('contextmenu', e => {
      window.menuSuppressed = e.defaultPrevented;
    }, {once: true})""")
    await sphere.click(button="right")
    assert await page.evaluate("window.menuSuppressed")
    assert await near_path.get_attribute("d") == rotated_grid
    async with page.expect_download() as pending:
        await page.click("#detector-save")
    download = await pending.value
    assert download.suggested_filename.endswith("-diffraction.png")
    data = (await download.path()).read_bytes()
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    assert struct.unpack(">II", data[16:24])[0] >= 1400
    # The axis colors must survive the SVG-to-PNG conversion in the actual download.
    assert await page.evaluate(
        r"""async encoded => {
      const image = new Image();
      image.src = "data:image/png;base64," + encoded;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, image.width / 2, image.height).data;
      const colors = new Set([...document.querySelectorAll('.cell-axis-label')].map(el =>
        getComputedStyle(el).fill.match(/\d+/g).join(",")));
      for (let i = 0; i < pixels.length && colors.size; i += 4)
        colors.delete([pixels[i], pixels[i+1], pixels[i+2]].join(","));
      return !colors.size;
    }""",
        base64.b64encode(data).decode(),
    )
    await page.click("#ewald-beam")
    assert math.dist(await point(".sphere-center"), origin) < 1e-6
    assert await point(".origin") == origin
    await page.click("#ewald-reset")
    assert await near_path.get_attribute("d") == before_grid
    assert await page.locator("#detector-image").inner_html() == spot_positions
    assert math.dist((await camera())["position"], inspected["position"]) < 1e-8
    await page.focus("#detector-omega")
    await page.keyboard.press("Home")
    assert not await page.locator("#detector-image .detector-hit").count()
    assert not await sphere.locator(
        ".spot-label, .tracked-node, .detector-plane"
    ).count()
    assert await planes() is None
    await page.click("#ewald-beam")
    await page.keyboard.press("Escape")
    assert not await page.is_visible("#xrd-workspace")
    await choose_tool(page, "#mode-diffraction")
    assert await page.is_visible("#detector-window")
    await check_starting_beam()
    await page.click("#detector-open-options")
    await page.click("#detector-mount summary")
    identity = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
    sample = {
        "orientations": [
            {"candidate": "A", "orientation_matrix": identity},
            {
                "candidate": "B",
                "orientation_matrix": [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
            },
        ],
        "phase_smith_plane_vectors_m_and_directions": [
            [0, 0, 0.2],
            [0, 1, 0],
            [1, 0, 0],
            [0, 0, 1],
            [1, 0, 1],
        ],
    }
    await page.locator("#detector-orientation-file").set_input_files(
        {
            "name": "orientations.json",
            "mimeType": "application/json",
            "buffer": json.dumps(sample).encode(),
        }
    )
    await page.select_option("#detector-candidate", label="B")
    await page.fill("#detector-set-angle", "-12.5")
    await page.click("#detector-mount-form [type=submit]")
    assert "Orientation applied" in await page.inner_text("#detector-mount-status")
    assert await page.input_value("#detector-omega") == "-12.5"
    await page.fill("#detector-axis", "0 0 0")
    await page.click("#detector-mount-form [type=submit]")
    assert "nonzero" in await page.inner_text("#detector-mount-status")
    assert await page.input_value("#detector-omega") == "-12.5"
    await page.click("#detector-mount summary")
    await page.click("#detector-calibration summary")
    await page.locator("#detector-poni").set_input_files(
        {
            "name": "offset.poni",
            "mimeType": "text/plain",
            "buffer": (
                'Detector: Detector\nDetector_config: {"pixel1":0.0002,"pixel2":0.0001,"max_shape":[1000,2200]}\n'
                "Distance: 0.065\nPoni1: 0.11\nPoni2: 0.095\nRot1: 0.02\nRot2: 0.035\nRot3: -0.03\nWavelength: 1e-10"
            ).encode(),
        }
    )
    await page.wait_for_function(
        "document.querySelector('#detector-distance').disabled"
    )
    assert await page.text_content("#detector-size") == "2200 × 1000 px"
    assert await page.locator("#detector-image rect.sensor").count()
    await page.click("#detector-options-done")
    await page.click("#detector-next")
    assert "column " in await page.inner_text("#detector-detail")
    await page.click("#detector-open-options")
    await page.click("#detector-clear-poni")
    await page.click("#detector-options-done")
    assert await page.text_content("#detector-size") == "200 mm diameter"
    if width > 500:
        # Verify Inspect in 3D pins the reflecting plane family, aligns the main camera,
        # keeps XRD open, and allows free orbiting without changing Detector's reflection.
        await page.fill("#radiation-wavelength", "0.75")
        await page.locator("#radiation-wavelength").press("Tab")
        await page.fill("#detector-hkl", "2 0 0")
        await page.locator("#detector-hkl").press("Enter")
        await page.click("#detector-next")
        assert await page.locator("#detector-image .active-spot").count()
        spot_before = await page.input_value("#detector-spots")
        await page.click("#detector-inspect-3d")
        assert await page.is_visible("#xrd-workspace")
        assert await page.input_value("#detector-spots") == spot_before

        # Electron SAED: load Diamond (Fd-3m) and verify dynamical (0 0 2) double diffraction,
        # Kinematical toggle, Find (hkl), and .psv Ewald camera zoom + Electron SAED roundtrip.
        await page.locator("#file").set_input_files(
            HERE.parent / "public/structures/diamond.cif"
        )
        await page.wait_for_function("window.viewerDiagnostics().block!=='1000053'")
        await page.select_option("#radiation-probe", "electron")
        assert await page.is_visible("#detector-ed-bar")
        assert await page.is_visible("#detector-ed-legend")
        await page.click('#detector-ed-bar [data-zone="1 1 0"]')
        assert await page.locator("#detector-image .double-diffraction-ring").count() >= 2
        await page.fill("#detector-hkl", "0 0 2")
        await page.locator("#detector-hkl").press("Enter")
        assert "Double diffraction" in await page.inner_text("#detector-detail")
        # Switch to Kinematical: double-diffraction rings and legend hide, (0 0 2) disappears
        await page.click("#detector-ed-kinematical")
        assert not await page.is_visible("#detector-ed-legend")
        assert await page.locator("#detector-image .double-diffraction-ring").count() == 0
        await page.click("#detector-ed-dynamical")
        assert await page.is_visible("#detector-ed-legend")
        # In-plane crystal rotation φ: spring-return slider drives velocity and Beam φ accepts exact angles
        await page.fill("#detector-hkl", "0 0 2")
        await page.locator("#detector-hkl").press("Enter")
        detail_phi0 = await page.inner_text("#detector-detail")
        assert "y = 0.00 mm" in detail_phi0, detail_phi0
        await page.locator("#detector-ed-spring-phi").evaluate(
            "el => { el.value = '0.6'; el.dispatchEvent(new Event('input', { bubbles: true })); }"
        )
        assert "°/s" in await page.inner_text("#detector-ed-rate-phi")
        await page.wait_for_function("Math.abs(Number(document.getElementById('detector-ed-phi').value)) > 0.05")
        await page.locator("#detector-ed-spring-phi").dispatch_event("pointerup")
        assert await page.input_value("#detector-ed-spring-phi") == "0"
        assert await page.inner_text("#detector-ed-rate-phi") == "0°/s"
        await page.fill("#detector-ed-phi", "90")
        await page.locator("#detector-ed-phi").press("Enter")
        assert await page.input_value("#detector-ed-phi") == "90.00"
        detail_phi90 = await page.inner_text("#detector-detail")
        assert "z = 0.00 mm" in detail_phi90 and "y = 0.00 mm" not in detail_phi90, detail_phi90
        if width > 500:
            # Zoom Ewald sphere, export .psv project, reopen on a fresh load, and verify Ewald zoom + SAED + φ persist
            await page.click("#ewald-in")
            await page.click("#ewald-in")
            scale_zoomed = await page.evaluate(
                "document.querySelector('#detector-ewald circle.lattice-node')?.r.baseVal.value"
            )
            async with page.expect_download() as pending:
                await reveal_control(page, "#project-save")
                await page.locator("#project-save").click()
            psv_download = await pending.value
            psv_bytes = Path(await psv_download.path()).read_bytes()
            await page.goto(URL)
            await page.wait_for_function("window.viewerDiagnostics?.().block")
            await page.locator("#file").set_input_files(
                {
                    "name": "diamond-saed.psv",
                    "mimeType": "application/json",
                    "buffer": psv_bytes,
                }
            )
            await page.wait_for_function(
                "document.getElementById('project-status').textContent === 'Opened diamond-saed.psv.'"
            )
            assert await page.is_visible("#detector-ed-bar")
            assert await page.is_visible("#detector-ed-legend")
            assert await page.input_value("#detector-ed-phi") == "90.00"
            scale_restored = await page.evaluate(
                "document.querySelector('#detector-ewald circle.lattice-node')?.r.baseVal.value"
            )
            assert abs(scale_restored - scale_zoomed) < 0.05
            await page.click("#detector-ed-zero")
            assert await page.input_value("#detector-ed-phi") == "0.00"
    assert not errors, errors
    await page.close()


async def main():
    async with async_playwright() as p:
        options = {"args": ["--enable-unsafe-swiftshader"]}
        if os.environ.get("BROWSER_CHANNEL"):
            options["channel"] = os.environ["BROWSER_CHANNEL"]
        b = await p.chromium.launch(**options)
        for w, h in [(1280, 900), (390, 844)]:
            await check(b, w, h)
        await b.close()


if __name__ == "__main__":
    asyncio.run(main())
