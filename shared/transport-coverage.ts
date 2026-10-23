import { logisticsCoverage } from "./transport-logistics"

export interface TransportCoverage {
  logo: string
  source: string
  checkedAt: string
  destinations: string[]
  warehouses: string[]
  note: string
  destinationSource?: string
  logisticsSource?: string
}

// Public company profile disclosures; warehouse presence never implies delivery coverage.
const originalCoverage: Record<string, TransportCoverage> = {
  jdl: {
    logo: "/transport-logos/jdl.webp",
    source: "https://www.amz123.com/jdl",
    checkedAt: "2026-10-23",
    destinations: [],
    warehouses: [],
    note: "海外仓覆盖全球26个国家和地区；此资料未逐一列明",
  },
  fest7: {
    logo: "/transport-logos/fest7.webp",
    source: "https://www.amz123.com/fest7",
    checkedAt: "2026-10-23",
    destinations: [],
    warehouses: [
      "意大利",
    ],
    note: "意大利本土华人团队，总仓储面积8500平方",
  },
  dicang: {
    logo: "/transport-logos/dicang.webp",
    source: "https://www.amz123.com/dicang",
    checkedAt: "2026-10-23",
    destinations: [],
    warehouses: [],
    note: "聚焦欧美海外仓业务；未明确具体国家及运输范围",
  },
  btdhwc: {
    logo: "/transport-logos/btdhwc.webp",
    source: "https://www.amz123.com/btdhwc",
    checkedAt: "2026-10-23",
    destinations: [],
    warehouses: [
      "美国",
    ],
    note: "全资自营美东海外仓",
  },
  mkite: {
    logo: "/transport-logos/mkite.webp",
    source: "https://www.amz123.com/mkite",
    checkedAt: "2026-10-23",
    destinations: [
      "北美",
    ],
    warehouses: [
      "加拿大",
      "北美",
    ],
    note: "北美市场的头程运输、尾程通关、海外仓配；在北美各主要城市共建立海外仓储面积",
  },
  ytd: {
    logo: "/transport-logos/ytd.webp",
    source: "https://www.amz123.com/ytd",
    checkedAt: "2026-10-23",
    destinations: [
      "美国",
      "加拿大",
      "中国香港",
    ],
    warehouses: [],
    note: "退运香港、中美快线小包、加拿大美国双向转运",
  },
  ywdps: {
    logo: "/transport-logos/ywdps.webp",
    source: "https://www.amz123.com/ywdps",
    checkedAt: "2026-10-23",
    destinations: [
      "美国",
    ],
    warehouses: [
      "美国",
    ],
    note: "自营美东/美西海外仓；主要服务包括一件代发/派送",
  },
  gandaofull: {
    logo: "/transport-logos/gandaofull.webp",
    source: "https://www.amz123.com/gandaofull",
    checkedAt: "2026-10-23",
    destinations: [],
    warehouses: [],
    note: "提供海外仓储、店铺运营、产品与订单全流程管理；未明确具体服务国家",
  },
  uccang: {
    logo: "/transport-logos/uccang.webp",
    source: "https://www.amz123.com/uccang",
    checkedAt: "2026-10-23",
    destinations: [],
    warehouses: [
      "美国",
    ],
    note: "海外仓位于美国纽约，在美国拥有仓配中心",
  },
  zpai: {
    logo: "/transport-logos/zpai.webp",
    source: "https://www.amz123.com/zpai",
    checkedAt: "2026-10-23",
    destinations: [
      "美国",
      "加拿大",
      "德国",
    ],
    warehouses: [],
    note: "提供DDP/DDU物流服务，业务范围涵盖美国，加拿大，德国等国家和地区",
  },
  panethostech: {
    logo: "/transport-logos/panethostech.webp",
    source: "https://www.amz123.com/panethostech",
    checkedAt: "2026-10-23",
    destinations: [
      "美国",
    ],
    warehouses: [
      "美国",
    ],
    note: "在美国战略性布局四大物流服务中心；提供从头程衔接、海外仓储、订单履约到末端配送的全链路物流解决方案",
  },
  xjexpress: {
    logo: "/transport-logos/xjexpress.webp",
    source: "https://www.amz123.com/xjexpress",
    checkedAt: "2026-10-23",
    destinations: [],
    warehouses: [
      "美国",
    ],
    note: "美国海外仓布局美西LA仓、美中IL仓",
  },
  amassecom: {
    logo: "/transport-logos/amassecom.webp",
    source: "https://www.amz123.com/amassecom",
    checkedAt: "2026-10-23",
    destinations: [
      "美国",
      "加拿大",
      "英国",
    ],
    warehouses: [],
    note: "一件代发、LTL卡车派送、多渠道暂存中转等服务；覆盖美国、加拿大、英国",
  },
  ticehato: {
    logo: "/transport-logos/ticehato.webp",
    source: "https://www.amz123.com/ticehato",
    checkedAt: "2026-10-23",
    destinations: [
      "美国",
    ],
    warehouses: [
      "美国",
    ],
    note: "在纽约、休斯顿等地自营仓储中心；全美送达",
  },
  shanbiao: {
    logo: "/transport-logos/shanbiao.webp",
    source: "https://www.amz123.com/shanbiao",
    checkedAt: "2026-10-23",
    destinations: [],
    warehouses: [
      "美国",
    ],
    note: "提供美国本土仓储、移仓换标、FBA中转服务",
  },
  linkfreight: {
    logo: "/transport-logos/linkfreight.webp",
    source: "https://www.amz123.com/linkfreight",
    checkedAt: "2026-10-23",
    destinations: [
      "美国",
    ],
    warehouses: [
      "美国",
    ],
    note: "美东自营仓；全美一件代发",
  },
  jichufuwu: {
    logo: "/transport-logos/jichufuwu.webp",
    source: "https://www.amz123.com/jichufuwu",
    checkedAt: "2026-10-23",
    destinations: [],
    warehouses: [
      "美国",
      "加拿大",
      "墨西哥",
      "英国",
      "德国",
      "巴西",
      "菲律宾",
    ],
    note: "在美国、加拿大、墨西哥、英国、德国、巴西、菲律宾建成全球服务网络，提供仓储与履约服务",
  },
  gete: {
    logo: "/transport-logos/gete.webp",
    source: "https://www.amz123.com/gete",
    checkedAt: "2026-10-23",
    destinations: [],
    warehouses: [
      "美国",
      "加拿大",
      "墨西哥",
      "英国",
      "德国",
      "意大利",
      "西班牙",
      "法国",
      "日本",
    ],
    note: "在美国、加拿大、墨西哥、英国、德国、意大利、西班牙、法国、日本九个国家拥有自营仓库",
  },
  octopiahwc: {
    logo: "/transport-logos/octopiahwc.webp",
    source: "https://www.amz123.com/octopiahwc",
    checkedAt: "2026-10-23",
    destinations: [],
    warehouses: [],
    note: "作为法国本土电商平台Cdiscount的官方仓，提供一件代发服务；未明确仓库所在地",
  },
  yjhwc: {
    logo: "/transport-logos/yjhwc.webp",
    source: "https://www.amz123.com/yjhwc",
    checkedAt: "2026-10-23",
    destinations: [],
    warehouses: [
      "美国",
      "德国",
      "英国",
      "意大利",
      "法国",
      "西班牙",
      "澳大利亚",
    ],
    note: "目前所布局的海外仓（美，德，英，意，法，西，澳）",
  },
  jlwl: {
    logo: "/transport-logos/jlwl.webp",
    source: "https://www.amz123.com/jlwl",
    checkedAt: "2026-10-23",
    destinations: [],
    warehouses: [],
    note: "头程海运，海外仓清提派、VC中转、FBA中转；未明确具体服务国家",
  },
  wanxiang: {
    logo: "/transport-logos/wanxiang.webp",
    source: "https://www.amz123.com/wanxiang",
    checkedAt: "2026-10-23",
    destinations: [],
    warehouses: [
      "美国",
      "加拿大",
      "欧洲",
      "东南亚",
    ],
    note: "仓库分布在美国、加拿大、欧洲、东南亚",
  },
  broadi: {
    logo: "/transport-logos/broadi.webp",
    source: "https://www.amz123.com/broadi",
    checkedAt: "2026-10-23",
    destinations: [
      "美国",
    ],
    warehouses: [
      "美国",
    ],
    note: "在洛杉矶拥有仓储空间及自营卡车车队；全美48州长短途派送服务",
  },
  anmei: {
    logo: "/transport-logos/anmei.webp",
    source: "https://www.amz123.com/anmei",
    checkedAt: "2026-10-23",
    destinations: [
      "美国",
    ],
    warehouses: [
      "美国",
    ],
    note: "海外仓分布于洛杉矶、新泽西等城市，覆盖全美物流网络，提供专线、一件代发等服务",
  },
  xuansihwc: {
    logo: "/transport-logos/xuansihwc.webp",
    source: "https://www.amz123.com/xuansihwc",
    checkedAt: "2026-10-23",
    destinations: [
      "中国",
      "南非",
    ],
    warehouses: [],
    note: "专注于中国—南非跨境物流解决方案，服务网络覆盖中国与南非",
  },
  yqn: {
    logo: "/transport-logos/yqn.webp",
    source: "https://www.amz123.com/yqn",
    checkedAt: "2026-10-23",
    destinations: [
      "北美",
      "墨西哥",
    ],
    warehouses: [
      "美国",
      "墨西哥",
      "德国",
    ],
    note: "专注北美、墨西哥头仓配全链路服务；仓库位于美西、美东北、美东南、美中、墨西哥、德国",
  },
  dmyc: {
    logo: "/transport-logos/dmyc.webp",
    source: "https://www.amz123.com/dmyc",
    checkedAt: "2026-10-23",
    destinations: [],
    warehouses: [],
    note: "致力于欧美海外仓全方位尾端解决方案；未明确具体国家及仓库地址",
  },
  xinan: {
    logo: "/transport-logos/xinan.webp",
    source: "https://www.amz123.com/xinan",
    checkedAt: "2026-10-23",
    destinations: [
      "美国",
      "英国",
      "德国",
      "法国",
      "意大利",
      "加拿大",
    ],
    warehouses: [
      "美国",
      "英国",
      "德国",
    ],
    note: "美国、英国、德国、法国、意大利、加拿大等国家，一件代发等服务；自营英德美海外仓",
  },
  hpk: {
    logo: "/transport-logos/hpk.webp",
    source: "https://www.amz123.com/hpk",
    checkedAt: "2026-10-23",
    destinations: [
      "美国",
    ],
    warehouses: [
      "美国",
    ],
    note: "覆盖全美主要物流枢纽的自营仓网，提供一件代发、提拆派等全链路解决方案",
  },
  kingkongchain: {
    logo: "/transport-logos/kingkongchain.webp",
    source: "https://www.amz123.com/kingkongchain",
    checkedAt: "2026-10-23",
    destinations: [],
    warehouses: [],
    note: "拥有自己的海外仓；仅提及美国本土快递账号，未明确具体仓库及运输范围",
  },
  sgr: {
    logo: "/transport-logos/sgr.webp",
    source: "https://www.amz123.com/sgr",
    checkedAt: "2026-10-23",
    destinations: [
      "北美",
    ],
    warehouses: [
      "美国",
      "加拿大",
    ],
    note: "配送北美零售店；仓库位于美国休斯顿、芝加哥、纽约和加拿大多伦多",
  },
  mdhwc: {
    logo: "/transport-logos/mdhwc.webp",
    source: "https://www.amz123.com/mdhwc",
    checkedAt: "2026-10-23",
    destinations: [],
    warehouses: [
      "德国",
      "英国",
      "法国",
      "意大利",
      "西班牙",
      "波兰",
      "美国",
      "加拿大",
    ],
    note: "自营德、英、法、意、西、波、美、加8国仓库；跨国转运未明确目的地",
  },
  igetcang: {
    logo: "/transport-logos/igetcang.webp",
    source: "https://www.amz123.com/igetcang",
    checkedAt: "2026-10-23",
    destinations: [],
    warehouses: [
      "美国",
      "加拿大",
      "墨西哥",
      "英国",
      "德国",
      "意大利",
      "西班牙",
      "法国",
      "日本",
    ],
    note: "在美国、加拿大、墨西哥、英国、德国、意大利、西班牙、法国、日本九个国家拥有自营仓库",
  },
  unidoor: {
    logo: "/transport-logos/unidoor.webp",
    source: "https://www.amz123.com/unidoor",
    checkedAt: "2026-10-23",
    destinations: [
      "美国",
    ],
    warehouses: [
      "美国",
    ],
    note: "美线海运FBA头程；美国自营多仓覆盖东西部及中部核心城市",
  },
  concord: {
    logo: "/transport-logos/concord.webp",
    source: "https://www.amz123.com/concord",
    checkedAt: "2026-10-23",
    destinations: [],
    warehouses: [
      "美国",
    ],
    note: "位于美国加州洛杉矶Ontario，有售后维修仓及仓储物流仓；未明确派送范围",
  },
  bichain: {
    logo: "/transport-logos/bichain.webp",
    source: "https://www.amz123.com/bichain",
    checkedAt: "2026-10-23",
    destinations: [],
    warehouses: [
      "东南亚",
    ],
    note: "东南亚头部合规定制仓；未明确具体国家及运输范围",
  },
  seaya: {
    logo: "/transport-logos/seaya.webp",
    source: "https://www.amz123.com/seaya",
    checkedAt: "2026-10-23",
    destinations: [
      "东南亚",
    ],
    warehouses: [
      "菲律宾",
      "马来西亚",
      "越南",
      "泰国",
      "印度尼西亚",
      "墨西哥",
      "巴西",
    ],
    note: "东南亚专线头程海陆空运；自营海外仓覆盖东南亚、墨西哥、巴西，具体列出菲律宾、马来西亚、越南、泰国、印尼",
  },
  sziil: {
    logo: "/transport-logos/sziil.webp",
    source: "https://www.amz123.com/sziil",
    checkedAt: "2026-10-23",
    destinations: [
      "美国",
      "加拿大",
    ],
    warehouses: [],
    note: "美国加拿大国际物流一站式服务；未明确各国仓库位置",
  },
}

export const transportCoverage: Record<string, TransportCoverage> = { ...originalCoverage }
for (const [id, incoming] of Object.entries(logisticsCoverage)) {
  const current = originalCoverage[id]
  transportCoverage[id] = current
    ? {
        ...current,
        destinations: [...new Set([...current.destinations, ...incoming.destinations])],
        warehouses: [...new Set([...current.warehouses, ...incoming.warehouses])],
        logisticsSource: incoming.source,
        destinationSource: incoming.destinationSource,
        note: `${current.note}。补充物流资料：${incoming.note}`,
      }
    : incoming
}
