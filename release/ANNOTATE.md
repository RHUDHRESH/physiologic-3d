# Image annotation

Open [Annotate.html](Annotate.html) in a modern browser. It runs locally from the file, including three example frames. The first frame has two boxes and two polygon masks drawn by hand for practice. The other two are ready to label. These examples illustrate the editor and have no independent accuracy review.

## Label your images

1. Choose **Open images** and select one or more PNG or JPEG files. The first import replaces the examples and starts with a single class named Object. **Add images** appends later files. Use distinct filenames so the COCO output maps back to the correct files.
2. In **Classes**, use the pencil to rename a class across all images. Type a new name and choose **Add** to create and activate a class. Click a class to use it for drawing. The counts include all images. You can remove unused classes.
3. Choose **Box** and drag from one corner to the opposite corner. For a **Polygon**, click each boundary vertex, then click the first point or choose **Close polygon**. Each polygon must have 3 to 1,000 vertices, positive area and no crossing edges.
4. Choose **Select** and click the shape or its row in **Objects**. Drag the shape to move it, drag a handle to change a corner or vertex, or use **Selected class** to relabel that object. The area is in square pixels. The shape stays within the image.
5. Use thumbnails or arrows to switch images. Finish or cancel the current shape before switching images or tools. A frame counts as labeled once it contains an object.
6. Choose **Save project** before leaving. The page keeps work in memory until you close or reload it. Opening another project replaces the current one.

## Downloads

**Save project** downloads `annotations.project.json` with the images embedded as data URLs, the class list and all committed objects. Use **Open project** to resume. Treat the file as a copy of the original images, including any embedded metadata. Editing history stays in the tab and resets when files are imported. Large sets can exhaust browser memory. Work in smaller batches if needed.

**Export COCO** downloads `instances.json` for use alongside the original files. Keep their filenames unchanged. This export includes every image, even those with zero objects. Image, category and annotation IDs start at 1. Each object has an `image_id`, a `category_id`, `iscrowd: 0`, one polygon in `segmentation`, an enclosing `bbox` in `[left, top, width, height]` order and geometric `area`. Boxes use a rectangular polygon. Coordinates are integer pixels from the top left of the browser-decoded image. For JPEGs with EXIF rotation, ensure downstream tools display the same orientation. Each object uses one outline, without holes. A COCO file lacks the image bytes needed by **Open project**.

## Shortcuts

| Keys | Action |
| --- | --- |
| V, B, P | Select, box, polygon |
| Enter, Esc | Close polygon, cancel drawing or selection |
| Delete or Backspace | Delete selected object |
| Ctrl/⌘ + Z | Undo a change or remove the last draft vertex |
| Ctrl/⌘ + Shift + Z | Redo a committed change |
| ← or → | Previous or next image |
| H | Hide or show annotations |

## Checks

From this folder run `node annotate-test.mjs` for geometry, export, project validation and example image checks. Run `python annotate-qt.py` with PySide6 and Qt WebEngine for browser interaction, file round trips and responsive layout checks. The browser test writes its downloads to a temporary directory under the working directory and removes them afterward.
