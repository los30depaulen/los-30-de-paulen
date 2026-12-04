(function () {
  'use strict';

  const sampleEdge = 320;
  const previewEdge = 1080;
  const edgeAlpha = 8;
  const subjectAlpha = 40;

  function subjectBounds(image) {
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    const scale = Math.min(1, sampleEdge / Math.max(width, height));
    const sample = document.createElement('canvas');
    const sampleWidth = sample.width = Math.max(1, Math.round(width * scale));
    const sampleHeight = sample.height = Math.max(1, Math.round(height * scale));
    const context = sample.getContext('2d', { willReadFrequently: true });
    if (!context) return null;

    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, sampleWidth, sampleHeight);
    const { data } = context.getImageData(0, 0, sampleWidth, sampleHeight);
    let left = sampleWidth;
    let top = sampleHeight;
    let right = -1;
    let bottom = -1;
    let solidPixels = 0;

    for (let y = 0; y < sampleHeight; y += 1) {
      for (let x = 0; x < sampleWidth; x += 1) {
        const alpha = data[(y * sampleWidth + x) * 4 + 3];
        if (alpha < edgeAlpha) continue;
        if (alpha >= subjectAlpha) solidPixels += 1;
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
      }
    }

    const boundsWidth = right + 1 - left;
    const boundsHeight = bottom + 1 - top;
    // Keep an empty image, faint noise or a thin transparent frame as supplied.
    if (solidPixels < Math.max(12, sampleWidth * sampleHeight * .0012) ||
      (boundsWidth > sampleWidth * .89 && boundsHeight > sampleHeight * .89)) return null;

    // Leave room for antialiasing and preserve the original proportions even
    // when the visible subject touches one edge of the source image.
    const pad = Math.max(2, Math.max(boundsWidth, boundsHeight) * .065);
    return {
      left: Math.floor((left - pad) * width / sampleWidth),
      top: Math.floor((top - pad) * height / sampleHeight),
      right: Math.ceil((right + 1 + pad) * width / sampleWidth),
      bottom: Math.ceil((bottom + 1 + pad) * height / sampleHeight)
    };
  }

  function renderPreview(image, bounds) {
    const width = bounds.right - bounds.left;
    const height = bounds.bottom - bounds.top;
    const scale = Math.min(1, previewEdge / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;

    const x = Math.max(0, bounds.left);
    const y = Math.max(0, bounds.top);
    const sourceWidth = Math.min(image.naturalWidth, bounds.right) - x;
    const sourceHeight = Math.min(image.naturalHeight, bounds.bottom) - y;
    const scaleX = canvas.width / width;
    const scaleY = canvas.height / height;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, x, y, sourceWidth, sourceHeight,
      (x - bounds.left) * scaleX, (y - bounds.top) * scaleY,
      sourceWidth * scaleX, sourceHeight * scaleY);
    return canvas;
  }

  function trim(image) {
    if (!image?.naturalWidth || !image.naturalHeight) return null;
    const source = image.currentSrc || image.src || '';
    if (/\.(gif|apng)(?:$|[?#])/i.test(source) || /^data:image\/(gif|apng)[;,]/i.test(source)) return null;
    try {
      const bounds = subjectBounds(image);
      return bounds && renderPreview(image, bounds);
    } catch {
      // The unmodified image still works when its pixels cannot be read.
      return null;
    }
  }

  window.PaulenStoryFraming = Object.freeze({ trim });
})();
