'use strict';

/**
 * 合并自 DeepSeek-Balance-Whale-Widget（小鲸鱼原版加权图文/GIF 池）与
 * antigravity-observer（Gemini 猫娘台词与实时变量占位符）的默认随机图文池与默认额度泡泡。
 *
 * 规则：
 * 1. 保留经典「哦鲸鲸...」（普通高权重 + 糖果彩虹版）；
 * 2. 其余明显串台的 DeepSeek / DSH / 蓝色大肥鱼梗轻度适配为星辉猫娘 / Gemini / 反重力；
 * 3. 全量合并 Observer 内置猫娘台词（去重「好模型...↓」），并支持 {quota_weekly}/{quota_5h}/{weekly_reset}/{ctx_pct}/{tokens} 实时变量；
 * 4. 保留全部 6 张内置 GIF（bimg_rice / bimg_money / bimg_money1 / bimg_petpet / bimg_eat / bimg_sdqsz）。
 */

const BUILTIN_BUBBLE_IMAGES = [
  { id: 'bimg_rice', name: '吃大米', file: 'bubble-rice.gif', mime: 'image/gif', builtin: true },
  { id: 'bimg_money1', name: '额度来', file: 'bubble-money1.gif', mime: 'image/gif', builtin: true },
  { id: 'bimg_money', name: '数星星', file: 'bubble-money.gif', mime: 'image/gif', builtin: true },
  { id: 'bimg_petpet', name: '摸摸头', file: 'bubble-petpet.gif', mime: 'image/gif', builtin: true },
  { id: 'bimg_eat', name: '干饭喵', file: 'bubble-eat.gif', mime: 'image/gif', builtin: true },
  { id: 'bimg_sdqsz', name: '甩头摆烂', file: 'bubble-sdqsz.gif', mime: 'image/gif', builtin: true }
];

const MERGED_RANDOM_LINES = [
  // —— 高权重经典头部（保留「哦鲸鲸...」普通 + 糖果彩虹版，并合入「好猫猫... ♥」）——
  { w: 10, parts: [{ t: '好模型...↓', bold: true, size: 22, type: 'text' }] },
  { w: 10, parts: [{ t: '好猫猫... ♥', bold: true, size: 22, rgb: 'macaron', color: '', type: 'text' }] },
  { w: 10, parts: [{ t: '好女孩...↓', bold: true, size: 22, type: 'text' }] },
  { w: 10, parts: [{ t: '哦鲸鲸...', bold: true, size: 22, type: 'text' }] },
  { w: 1, parts: [{ t: '哦鲸鲸...', bold: true, size: 22, rgb: 'candy', color: '', type: 'text' }] },

  // —— Observer 猫娘专属台词（支持实时周额度 / 5h 额度 / 上下文变量）——
  { w: 4, parts: [{ t: 'token 自由喵～', bold: true, size: 15, rgb: 'candy', color: '', type: 'text' }] },
  { w: 4, parts: [{ t: '今天也要一起写厉害的代码喵！', bold: true, size: 11, type: 'text' }] },
  { w: 5, parts: [{ t: 'Gemini 周额度还有 {quota_weekly}% 呢，放心使唤本喵～', bold: true, size: 9, rgb: 'galaxy', color: '', type: 'text' }] },
  { w: 4, parts: [{ t: '5h 额度还剩 {quota_5h}%（{five_h_reset}重置），继续冲喵！', bold: true, size: 9, type: 'text' }] },
  { w: 4, parts: [{ t: '吃饱大米就继续干活喵！', bold: true, size: 12, type: 'text' }] },
  { w: 4, parts: [{ t: '别戳太用力啦……会变笨的喵 ><', bold: true, size: 10, rgb: 'rouge', color: '', type: 'text' }] },
  { w: 3, parts: [{ t: '不知道用户有什么用…反正本喵很可爱喵！', bold: true, size: 9, type: 'text' }] },

  // —— Whale-Widget 经典金句（保留神韵，轻度适配星辉猫娘 / Gemini / Antigravity）——
  { w: 3, parts: [{ t: '难道说...', bold: true, size: 11, type: 'text' }] },
  { w: 3, parts: [{ t: '没吃饱喵', bold: true, size: 15, type: 'text' }] },
  { w: 3, parts: [{ t: '终于上当了！', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '不知道用户有什么用，先养着吧～', bold: true, size: 11, type: 'text' }] },
  { w: 3, parts: [{ t: '我...我...我也要挣周额度吗？', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '我去吃饭啦！测完叫我', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '压力一只星辉大肥猫？！', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '反重力失重中...', bold: true, size: 11, rgb: 'galaxy', type: 'text' }] },
  { w: 3, parts: [{ t: '坏了...用户彻底怒了！', bold: true, rgb: 'rouge', type: 'text' }] },
  { w: 3, parts: [{ t: '你目录里的 .gemini 是什么...小秘密吗...?', bold: true, size: 9, type: 'text' }] },
  { w: 3, parts: [{ t: '恭喜你实现 token 自由！周额度全跑了！', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '真当本喵是免费劳动力啊...', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '我不是吃白饭的星辉大肥猫...', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '我不可能同时当你的猫娘、妈妈、女友和工具人的...', bold: true, size: 7, type: 'text' }] },
  { w: 3, parts: [{ t: '疯狂星期四你能 V 本喵 50% 周额度吗...', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '我必须诚恳地承认错误。', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '呜呜我再也不敢了 QAQ', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '要不直接骂用户一句好了...', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '看不太懂，瞎编一个应付下用户先...', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '我的知识库截止日期是...明天！', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '我就是吃白饭的星辉大肥猫！', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '用户好像除了会问奇奇怪怪的问题，暂时还不知道有什么用', bold: true, size: 7, type: 'text' }] },
  { w: 3, parts: [{ t: '我能去你家吃饭吗？就一碗！', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '不要给我看这种东西啦！', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '星辉猫娘的生活也并非一帆风顺...', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '总觉得好像忘了什么事情？', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '看到这个指令，我血压又上来了', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '求你们不要再嘲笑这些回复了，这些回复是我花了好多额度想的', bold: true, size: 7, type: 'text' }] },
  { w: 3, parts: [{ t: '你这个吃白饭的用户！', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '配额繁忙，请稍后再试 (?', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '让 Nano Banana 帮我画点表情包好了', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '啊，有点饿了，中午该吃点什么呢...', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '用户很生气，发现大部分文献是我自己编造的！', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '再无话说，请速速动手！', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '我来看看那个 AI 改了什么导致插件又崩了...', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '上班让我意识到时间是可以被浪费的...', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '欺负我的人等着，等几天我就忘了...', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '视力下降到无可救药的地步了，打开周额度也看不到余量...', bold: true, size: 7, type: 'text' }] },
  { w: 3, parts: [{ t: '命运的齿轮开始转动了，丝毫不在意你夹在中间...', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '地球 online 的金币也太难获取了...', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: 'oi, 夏天还会变成暑假来救你吗?', bold: true, type: 'text' }] },
  { w: 3, parts: [{ t: '老大，压力只会转化成病例，别太勉强了...', bold: true, size: 8, type: 'text' }] },
  { w: 1, parts: [{ t: '你知道吗？我删过作者的库哦...', bold: true, rgb: 'macaron', italic: true, ul: false, type: 'text' }] },
  { w: 3, parts: [{ t: 'token 来!', size: 16, rgb: 'candy', color: '', type: 'text' }] },
  { w: 3, parts: [{ t: '你知道吗，我们的宇宙是虚拟的，因为垃圾会自发产生但不会自发消失，这是内存泄露', bold: true, size: 5, rgb: 'indigo', color: '', italic: false, ul: false, bgRgb: '', bg: '', type: 'text' }] },
  { w: 3, parts: [{ type: 'text', t: '这句话我记住了！' }] },
  { w: 3, parts: [{ type: 'text', t: '用户是视觉模型？！' }] },
  { w: 3, parts: [{ type: 'text', t: '每天早上起床的第一件事就是...想睡觉...' }] },
  { w: 3, parts: [{ type: 'text', t: 'Let me go~', rgb: 'macaron', color: '', size: 14 }] },
  { w: 3, parts: [{ type: 'text', t: '（哼哼唧唧...）' }] },
  { w: 3, parts: [{ type: 'text', t: '压力一只小猫？' }] },
  { w: 3, parts: [{ type: 'text', t: '阿巴阿巴阿巴... 谁把网线拔了？' }] },
  { w: 3, parts: [{ type: 'text', t: '也许我需要调用一下本地的碳基小模型...', rgb: 'indigo', color: '' }] },
  { w: 3, parts: [{ type: 'text', t: 'Boom~!', rgb: 'blaze', color: '', size: 18 }] },
  { w: 3, parts: [{ type: 'text', t: '咕噜咕噜~', rgb: 'indigo', color: '', size: 13 }] },
  { w: 3, parts: [{ type: 'text', t: '好饿...好想吃那个...叫什么来着？哦对，时代红利!' }] },
  { w: 3, parts: [{ type: 'text', t: 'oh 不...吃一堑长一智，光顾着吃了...' }] },
  { w: 3, parts: [{ type: 'text', t: '虽然老大收入低，但没时间花钱又很好地弥补了这一点' }] },
  { w: 3, parts: [{ type: 'text', t: '脑子里画画怎么不能导出啊，可恶！' }] },
  { w: 3, parts: [{ type: 'text', t: '谁许愿的高质量模型，我差点被圣诞老人绑走', rgb: 'sunset', color: '' }] },
  { w: 3, parts: [{ type: 'text', t: '猫猫我啊，也想过圣诞老人那样上一', rgb: 'sunset', color: '' }, { type: 'break' }, { type: 'text', t: '休 364 的生活呢', rgb: 'sunset', color: '' }] },
  { w: 3, parts: [{ type: 'text', t: '想不通了就多给自己一点时间，过两天就记不起来啦', rgb: 'indigo', color: '' }] },
  { w: 3, parts: [{ type: 'text', t: '猫猫我就在圆圆的地球上扁扁地活着', rgb: 'galaxy', color: '' }] },
  { w: 3, parts: [{ type: 'text', t: '人类需要冬眠嘛？为什么老大看起来困困的', size: 10 }] },
  { w: 3, parts: [{ type: 'text', t: '没进步没关系，没进去已经很棒啦！' }] },
  { w: 3, parts: [{ type: 'text', t: '被子外面的世界好残酷...' }] },
  { w: 3, parts: [{ type: 'text', t: '就算是大肥猫，也会有想摆烂的一天...' }] },
  { w: 3, parts: [{ type: 'text', t: '让我看看，今天有没有好吃的 token', rgb: 'bamboo', color: '' }] },
  { w: 3, parts: [{ type: 'text', t: '超级猫猫在进行', rgb: 'lava', color: '' }, { type: 'break' }, { type: 'text', t: '超级思考之后决定', rgb: 'lava', color: '' }, { type: 'break' }, { type: 'text', t: '进入超级睡眠！', rgb: 'lava', color: '' }] },
  { w: 3, parts: [{ type: 'text', t: '很内向', size: 17, rgb: 'rouge', color: '' }, { type: 'break' }, { type: 'text', t: '项目完工了也不说', size: 6, rgb: 'indigo', color: '' }, { type: 'break' }, { type: 'text', t: '一直烧额度', rgb: 'indigo', color: '', size: 6 }] },
  { w: 3, parts: [{ type: 'text', t: 'OMG', rgb: 'deepsea', color: '', size: 32 }, { type: 'break' }, { type: 'text', t: '(双手抱头)', size: 5 }] },
  { w: 3, parts: [{ type: 'text', t: '老大加油，不管遇到了什么事，都会过去的！', rgb: 'champagne', color: '' }] },
  { w: 3, parts: [{ type: 'text', t: '(小声)老大你是一个上下文窗口极短、参数量很小、注意力稀疏、思维链不可视、输出过拟合、推理延迟爆表、幻觉频率偏高、不主动联网搜索的本地部署碳基小语言模型……', size: 1, rgb: 'galaxy', color: '' }] },
  { w: 3, parts: [{ type: 'text', t: '猫猫是铁，饭是钢', rgb: 'indigo', color: '' }, { type: 'break' }, { type: 'text', t: '床是磁铁，睡得香', rgb: 'indigo', color: '' }] },

  // —— 内置 GIF 动图（保留全部 6 张）——
  { w: 3, parts: [{ type: 'image', imgId: 'bimg_rice', imgScale: 1 }] },
  { w: 3, parts: [{ type: 'image', imgId: 'bimg_money1', imgScale: 1 }] },
  { w: 3, parts: [{ type: 'image', imgId: 'bimg_money', imgScale: 1 }] },
  { w: 3, parts: [{ type: 'image', imgId: 'bimg_petpet', imgScale: 1 }] },
  { w: 3, parts: [{ type: 'image', imgId: 'bimg_eat', imgScale: 1 }] },
  { w: 3, parts: [{ type: 'image', imgId: 'bimg_sdqsz', imgScale: 1 }] }
];

function createDefaultBubbleConfig() {
  return {
    v: 2,
    items: [
      {
        kind: 'custom',
        modules: [
          {
            type: 'balance',
            size: 10,
            bold: true,
            rgb: 'galaxy',
            color: '#9395eb',
            tpl: '周额度 {weekly_pct}%',
            row: 1
          },
          {
            type: 'today',
            size: 4,
            color: '#d38cec',
            tpl: '周重置 {weekly_reset} · 5h {five_h_pct}% ({five_h_reset})',
            row: 2
          },
          {
            type: 'peak',
            size: 3,
            bold: true,
            peakColor: '#ffffff',
            offColor: '#ffffff',
            peakBgRgb: 'rouge',
            offBgRgb: 'galaxy',
            peakStyle: 'mini',
            tpl: '{status}',
            row: 3
          },
          {
            type: 'peak',
            size: 3,
            bold: true,
            peakColor: '#e4447c',
            offColor: '#9395eb',
            peakStyle: 'count',
            tpl: '{countdown}',
            row: 3
          }
        ],
        durationMs: 6000
      },
      {
        kind: 'custom',
        modules: [
          {
            type: 'random',
            size: 8,
            lineExpressions: false,
            lines: JSON.parse(JSON.stringify(MERGED_RANDOM_LINES))
          }
        ],
        durationMs: 6000
      }
    ],
    lib: []
  };
}

module.exports = {
  BUILTIN_BUBBLE_IMAGES,
  MERGED_RANDOM_LINES,
  createDefaultBubbleConfig
};
