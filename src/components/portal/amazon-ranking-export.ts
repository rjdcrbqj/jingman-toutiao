import type { Zippable } from "fflate"
import type { AmazonKeywordSnapshot } from "@shared/amazon-keywords"
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate"

type Value = string | number | null
type Files = Record<string, Uint8Array>
const spreadsheet = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
const relationship = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
const packageNamespace = "http://schemas.openxmlformats.org/package/2006"
const xmlHeader = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>"

function escapeXml(value: string) {
  // XML 1.0 forbids these characters even in text nodes.
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u0008\v\f\u000E-\u001F]/g, "").replace(/[<>&"]/g, character =>
    ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "\"": "&quot;" })[character]!)
}

function xmlPart(files: Files, path: string) {
  if (!files[path]) throw new Error("原始工作簿的图片资料不完整。")
  return new DOMParser().parseFromString(strFromU8(files[path]), "application/xml").documentElement
}

function readImagePaths(files: Files, rowCount: number) {
  const metadata = xmlPart(files, "xl/metadata.xml")
  const valueMetadata = metadata.getElementsByTagName("valueMetadata")[0]
  const futureMetadata = [...metadata.getElementsByTagName("futureMetadata")].find(element => element.getAttribute("name") === "XLRICHVALUE")
  const richValues = xmlPart(files, "xl/richData/rdrichvalue.xml").children
  const richLinks = xmlPart(files, "xl/richData/richValueRel.xml").children
  const targets = new Map([...xmlPart(files, "xl/richData/_rels/richValueRel.xml.rels").children]
    .map(element => [element.getAttribute("Id"), element.getAttribute("Target")]))

  // Snapshot rows are read from the first sheet, skipping blank rows. Column D is the required ASIN.
  const sheet = strFromU8(files["xl/worksheets/sheet1.xml"])
  const images = []
  for (const [, rowNumber, cells] of sheet.matchAll(/<row r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
    if (Number(rowNumber) < 5 || !cells.includes(`<c r="D${rowNumber}"`)) continue
    const valueId = cells.match(/<c r="A\d+"[^>]* vm="(\d+)"/)?.[1]
    const record = valueId ? valueMetadata?.children[Number(valueId) - 1]?.firstElementChild : null
    const future = record?.getAttribute("v")
    const richIndex = future == null ? null : futureMetadata?.children[Number(future)]?.getElementsByTagNameNS("*", "rvb")[0]?.getAttribute("i")
    const picture = richIndex == null ? null : richValues[Number(richIndex)]?.firstElementChild?.textContent
    const id = picture == null ? null : richLinks[Number(picture)]?.getAttributeNS(relationship, "id")
    const path = targets.get(id)
    images.push(path && /^\.\.\/media\/[\w.-]+\.(?:jpe?g|png)$/i.test(path) ? path.replace("../", "xl/") : undefined)
  }
  if (images.length !== rowCount) throw new Error("原始工作簿行号无法与榜单对应。")
  return images
}

function columnName(index: number) {
  let result = ""
  for (let remaining = index + 1; remaining > 0; remaining = Math.floor((remaining - 1) / 26)) {
    result = String.fromCharCode(65 + (remaining - 1) % 26) + result
  }
  return result
}

function cell(ref: string, value: Value | undefined, style = 0) {
  if (value == null || value === "") return ""
  if (typeof value === "number") return `<c r="${ref}" s="${style}"><v>${value}</v></c>`
  return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`
}

function relationships(links: string[]) {
  return `<Relationships xmlns="${packageNamespace}/relationships">${links.join("")}</Relationships>`
}

function link(id: string, kind: string, target: string, external = false) {
  return `<Relationship Id="${id}" Type="${relationship}/${kind}" Target="${escapeXml(target)}"${external ? " TargetMode=\"External\"" : ""}/>`
}

function anchor(index: number, imageId: string, name: string) {
  const width = 128 * 9525
  const height = 105 * 9525
  // The original and daily workbooks normalize their product pictures to 144 × 118.
  return `<xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>38100</xdr:colOff><xdr:row>${index}</xdr:row><xdr:rowOff>38100</xdr:rowOff></xdr:from>
    <xdr:ext cx="${width}" cy="${height}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${index + 1}" name="${escapeXml(name)}"/><xdr:cNvPicPr/></xdr:nvPicPr>
    <xdr:blipFill><a:blip r:embed="${imageId}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>
    <xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`
}

const styles = `<styleSheet xmlns="${spreadsheet}">
  <fonts count="2"><font><sz val="11"/><name val="Microsoft YaHei"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font></fonts>
  <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF18345B"/><bgColor indexed="64"/></patternFill></fill></fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
  <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`

export async function filteredWorkbook(url: string, columns: string[], sourceRows: Value[][], selected: Value[][]) {
  const response = await fetch(url)
  if (!response.ok) throw new Error("原始含图工作簿暂时无法下载，请重试。")
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()), { filter: ({ name }) =>
    name === "xl/metadata.xml" || name === "xl/worksheets/sheet1.xml" || name.startsWith("xl/richData/") || name.startsWith("xl/media/"),
  })
  const imagePaths = readImagePaths(files, sourceRows.length)
  const rowIndex = new Map(sourceRows.map((row, index) => [row, index]))
  const imageColumn = columns.indexOf("主图来源链接")
  const pictureByUrl = new Map<Value, string>()
  sourceRows.forEach((row, index) => {
    const picture = imagePaths[index]
    if (picture && row[imageColumn]) pictureByUrl.set(row[imageColumn], picture)
  })

  const output: Zippable = {}
  const write = (path: string, xml: string) => {
    output[path] = strToU8(xmlHeader + xml)
  }
  const imageIds = new Map<string, string>()
  const imageLinks: string[] = []
  const sheetLinks = [link("rId1", "drawing", "../drawings/drawing1.xml")]
  const hyperlinks: string[] = []
  const anchors: string[] = []
  const header = ["产品主图", ...columns]
  const columnIds = header.map((_, index) => columnName(index))
  const widths = [21, 43, 9, 15, 61, 14, 15, 13]
  const rows = [`<row r="1" ht="24" customHeight="1">${header.map((title, index) => cell(`${columnIds[index]}1`, title, 1)).join("")}</row>`]

  for (const [index, row] of selected.entries()) {
    const number = index + 2
    const sourceIndex = rowIndex.get(row)
    const picture = (sourceIndex === undefined ? undefined : imagePaths[sourceIndex]) ?? pictureByUrl.get(row[imageColumn])
    if (!picture || !files[picture]) throw new Error(`商品 ${row[2]} 的原始主图暂缺，请重试或缩小筛选范围。`)
    let imageId = imageIds.get(picture)
    if (!imageId) {
      imageId = `rId${imageIds.size + 1}`
      imageIds.set(picture, imageId)
      output[picture] = [files[picture], { level: 0 }]
      imageLinks.push(link(imageId, "image", picture.replace("xl/", "../")))
    }
    anchors.push(anchor(index + 1, imageId, String(row[2])))
    const cells = row.map((value, col) => {
      const ref = `${columnIds[col + 1]}${number}`
      if ((columns[col] === "商品链接" || columns[col] === "主图来源链接" || columns[col] === "官网榜单") && typeof value === "string" && value.startsWith("https://")) {
        const id = `rId${sheetLinks.length + 1}`
        sheetLinks.push(link(id, "hyperlink", value, true))
        hyperlinks.push(`<hyperlink ref="${ref}" r:id="${id}"/>`)
      }
      return cell(ref, value)
    })
    rows.push(`<row r="${number}" ht="85" customHeight="1">${cells.join("")}</row>`)
  }

  write("[Content_Types].xml", `<Types xmlns="${packageNamespace}/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>
    <Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/>
    <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
    <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
    <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
    <Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>
  </Types>`)
  write("_rels/.rels", relationships([link("rId1", "officeDocument", "xl/workbook.xml")]))
  write("xl/workbook.xml", `<workbook xmlns="${spreadsheet}" xmlns:r="${relationship}"><bookViews><workbookView/></bookViews><sheets><sheet name="筛选结果" sheetId="1" r:id="rId1"/></sheets></workbook>`)
  write("xl/_rels/workbook.xml.rels", relationships([link("rId1", "worksheet", "worksheets/sheet1.xml"), link("rId2", "styles", "styles.xml")]))
  write("xl/styles.xml", styles)
  write("xl/worksheets/sheet1.xml", `<worksheet xmlns="${spreadsheet}" xmlns:r="${relationship}">
    <sheetViews><sheetView workbookViewId="0"><pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>
    <cols>${widths.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join("")}<col min="9" max="${header.length}" width="21" customWidth="1"/></cols>
    <sheetData>${rows.join("")}</sheetData><autoFilter ref="A1:${columnIds.at(-1)}${selected.length + 1}"/>
    ${hyperlinks.length ? `<hyperlinks>${hyperlinks.join("")}</hyperlinks>` : ""}<drawing r:id="rId1"/>
  </worksheet>`)
  write("xl/worksheets/_rels/sheet1.xml.rels", relationships(sheetLinks))
  write("xl/drawings/drawing1.xml", `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"
    xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${relationship}">${anchors.join("")}</xdr:wsDr>`)
  write("xl/drawings/_rels/drawing1.xml.rels", relationships(imageLinks))
  return zipSync(output, { level: 3 })
}

export function keywordWorkbook(snapshot: AmazonKeywordSnapshot) {
  const sheets: { name: string, widths: number[], rows: Value[][] }[] = [
    {
      name: "美国站搜索词排名",
      widths: [14, 48, 48, 14, 14],
      rows: [
        ["本周排名", "原文搜索词", "中文对照", "上周排名", "名次变化"],
        ...snapshot.rows.map(({ rank, term, translation, previousRank }) =>
          [rank, term, translation ?? null, previousRank, previousRank === null ? null : previousRank - rank]),
      ],
    },
    {
      name: "每周高频单词",
      widths: [30, 20, 25, 24],
      rows: [
        ["单词", "涉及搜索词条数", "榜单更新时间", "参与统计的前 N 名"],
        ...snapshot.words.map(({ word, count }) => [word, count, snapshot.updated, snapshot.digestSize ?? 1000]),
      ],
    },
  ]
  const output: Zippable = {}
  const write = (path: string, xml: string) => {
    output[path] = strToU8(xmlHeader + xml)
  }
  const types = sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
  write("[Content_Types].xml", `<Types xmlns="${packageNamespace}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${types.join("")}</Types>`)
  write("_rels/.rels", relationships([link("rId1", "officeDocument", "xl/workbook.xml")]))
  write("xl/workbook.xml", `<workbook xmlns="${spreadsheet}" xmlns:r="${relationship}"><bookViews><workbookView/></bookViews><sheets>${sheets.map(({ name }, i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`)
  write("xl/_rels/workbook.xml.rels", relationships([...sheets.map((_, i) => link(`rId${i + 1}`, "worksheet", `worksheets/sheet${i + 1}.xml`)), link("rId3", "styles", "styles.xml")]))
  write("xl/styles.xml", styles)
  for (const [index, { widths, rows }] of sheets.entries()) {
    const data = rows.map((row, i) => {
      const rowNumber = i + 1
      const cells = row.map((value, col) => cell(columnName(col) + rowNumber, value, i === 0 ? 1 : 0))
      return `<row r="${rowNumber}">${cells.join("")}</row>`
    })
    const cols = widths.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`)
    write(`xl/worksheets/sheet${index + 1}.xml`, `<worksheet xmlns="${spreadsheet}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols.join("")}</cols><sheetData>${data.join("")}</sheetData><autoFilter ref="A1:${columnName(widths.length - 1)}${rows.length}"/></worksheet>`)
  }
  return zipSync(output, { level: 3 })
}
