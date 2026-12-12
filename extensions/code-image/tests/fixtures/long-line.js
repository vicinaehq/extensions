const config = { name: "code-image", description: "A very long line that keeps going and going so that we can verify that nothing is ever silently truncated when the width is fixed", tags: ["vicinae", "offline", "png", "svg"] };
function short() {
  return config.tags.map((tag) => `#${tag}`).join(" ");
}
