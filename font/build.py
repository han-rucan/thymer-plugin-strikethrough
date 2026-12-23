# Font with one character, "~". Two in a row become zero-width empty glyphs.
# Run: uv run --no-project --with fonttools python build.py, then paste m.b64 into MARKS_FONT in plugin.js.
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
import base64
fb=FontBuilder(1000,isTTF=True)
fb.setupGlyphOrder([".notdef","asciitilde","mark"])
fb.setupCharacterMap({0x7E:"asciitilde"})
e=TTGlyphPen(None).glyph()
p=TTGlyphPen(None)
p.moveTo((70,270));p.qCurveTo((75,430),(195,430));p.qCurveTo((255,430),(310,365));p.qCurveTo((355,315),(395,315));p.qCurveTo((450,315),(455,430));p.lineTo((530,430));p.qCurveTo((525,250),(400,250));p.qCurveTo((335,250),(285,310));p.qCurveTo((235,365),(200,365));p.qCurveTo((145,365),(145,270));p.closePath()
fb.setupGlyf({".notdef":e,"asciitilde":p.glyph(),"mark":TTGlyphPen(None).glyph()})
fb.setupHorizontalMetrics({".notdef":(600,0),"asciitilde":(600,70),"mark":(0,0)})
fb.setupHorizontalHeader(ascent=800,descent=-200)
fb.setupNameTable({"familyName":"Strikethrough Marks","styleName":"Regular"})
fb.setupOS2(sTypoAscender=800,sTypoDescender=-200,usWinAscent=800,usWinDescent=200); fb.setupPost()
fb.addOpenTypeFeatures("feature ccmp { lookup A { sub asciitilde' asciitilde by mark; } A; lookup B { sub mark asciitilde' by mark; } B; } ccmp;")
fb.save("m.ttf"); from fontTools.ttLib import TTFont
f=TTFont("m.ttf"); f.save("m.ttf"); b=open("m.ttf","rb").read(); print(len(b)); open("m.b64","w").write(base64.b64encode(b).decode())
