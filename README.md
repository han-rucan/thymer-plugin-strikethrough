# Strikethrough — global plugin for Thymer

Thymer has no strikethrough format. This plugin adds one, using the Markdown convention: text between double tildes, `~~like this~~`, is shown struck through.

- **Ctrl+Shift+X** (**Cmd+Shift+X** on Mac) strikes through the selected text. With nothing selected, it strikes the whole line under the cursor.
- The same keys again remove it.
- You can also type the tildes yourself.
- Also in the Command Palette as **Strikethrough**.

Lines keep their type: a struck bullet stays a bullet and does not show up in Tasks. Bold, italic, links and references inside struck text are kept.

The tildes are ordinary text in the note, so the Markdown mirror and exports contain standard `~~strikethrough~~`.

## Limits

- The tildes are invisible but keep their width: there is a small gap around struck text, and the cursor moves through it.
- Without the plugin, the tildes are visible.
- Undo (Ctrl+Z) does not undo the shortcut: press it again instead.
- Code blocks and inline code are left alone.
- Struck text is drawn in the editor only, not in page titles or table views.

## Coming from version 1

Version 1 stored struck text in Thymer's hidden `underline` format (`__text__` in the mirror). That text now shows as underlined. Press the shortcut twice on the line to turn it into `~~text~~`.

## Install

In Thymer: **Plugins → Install from URL** → `https://github.com/han-rucan/thymer-plugin-strikethrough`

## Tests

`node --test`
