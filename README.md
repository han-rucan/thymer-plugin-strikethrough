# Strikethrough — global plugin for Thymer

Thymer has no strikethrough format. This plugin adds one.

- **Ctrl+Shift+X** (**Cmd+Shift+X** on Mac) strikes through the selected text. With nothing selected, it strikes the whole line under the cursor.
- The same keys again remove it, and undo works.
- Also in the Command Palette as **Strikethrough**.

Lines keep their type: a struck bullet stays a bullet and does not show up in Tasks.

## Limits

- Struck text is stored in Thymer's own `underline` format, which its menus never use, and drawn with a line through it. Without the plugin it shows as underlined, and it exports to Markdown as `__text__`. Text that was already underlined shows as struck.
- **Other plugins can delete struck text.** Thymer's plugin SDK (`setSegments`) silently drops `underline` text, so a plugin or MCP tool that rewrites a line containing struck text loses it.
- The plugin calls an internal function of the editor. If a Thymer update changes it, the plugin stops working and says so, without touching your text.
- A piece of text has one format at a time: striking bold or italic text replaces that format.

## Install

In Thymer: **Plugins → Install from URL** → `https://github.com/han-rucan/thymer-plugin-strikethrough`

## Tests

`node --test`
