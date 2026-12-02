# Hangul fonts

Fallback fonts for Korean text. They contain only the Hangul and CJK punctuation ranges; Latin text keeps the theme fonts.

| File | Source | Used for |
|-|-|-|
| `hangul_sans_light.woff2`, `hangul_sans_medium.woff2` | [NanumSquare Neo](https://hangeul.naver.com/fonts/search?f=nanum) Light (light) and Regular (medium), subset and renamed to "exDEXex Hangul Sans" so the modified files do not carry the original font name | Interface text |
| `d2coding.woff2` | [D2Coding](https://github.com/naver/d2codingfont) 1.3.2, subset | Terminal |

Both fonts are licensed under the SIL Open Font License 1.1 (`OFL-NanumSquareNeo.txt`, `OFL-D2Coding.txt`).

To rebuild a file from the original font (requires `fonttools` and `brotli`), subset it and set the family name to "exDEXex Hangul Sans":

```sh
pyftsubset FONT.ttf --flavor=woff2 --layout-features='*' \
  --unicodes="U+1100-11FF,U+3000-303F,U+3130-318F,U+A960-A97F,U+AC00-D7A3,U+D7B0-D7FF,U+FF01-FF60" \
  --output-file=OUT.woff2
```
