import Foundation

/// What a short line's own grammar says, the same rule as the learning core's `lineForm` (src/core/ack.ts, S6).
/// No list of reactions: question words, question particles and marks, auxiliaries, pronouns, truth words, numbers
/// with a unit, time words, places, demonstratives and possessives are closed grammatical classes.
///
/// - `asks`: a question word (with or without a mark), a choice (A-not-A, 还是, "or"), or a yes/no question that has
///   content of its own (is it far? 你去吗？ 坏了吗？).
/// - `tells`: a number with a unit, a time, a place, a thing pointed at or owned, an aspect, a request, someone.
/// - `echo`: a yes/no question with no content of its own (really? is it? 是吗？ 对不对？ 不会吧？): it only echoes or
///   weighs what was said. Not a turn by form; behaviour decides it.
/// - `reacts`: a reaction by form alone, with no meaning check needed: only interjections and response words (oh, wow,
///   yeah, okay, 嗯, 哦, 哈哈), a repetition (对对对, right, right, 可以可以), or a short line led by an interjection (oh no,
///   哦，这样). Never true when `turn` is. A short line that is neither a turn nor a reaction by its form ("her phone
///   died", 外卖到了) is for a meaning check to judge; with none it is a turn (the core's rule S7).
///
/// Both test suites read `src/core/__tests__/fixtures/line-form.json`, so the engine and the core agree line for line.
struct LineForm: Equatable {
  let asks: Bool
  let tells: Bool
  let echo: Bool
  let reacts: Bool
  var turn: Bool { asks || tells }

  /// `family`: "zh" for Chinese, anything else is read as English.
  init(_ text: String, family: String) {
    let trimmed = Self.strip.replace(text.trimmingCharacters(in: .whitespacesAndNewlines))
    let question = trimmed.hasSuffix("?") || trimmed.hasSuffix("？")
    if family == "zh" {
      let bare = Self.zhTrailing.replace(trimmed)
      let han = Self.zhMarks.replace(bare)
      let core = Self.zhLead.replace(Self.zhFinal.replace(han))
      let truthTag = Self.zhTruth.test(core)
      let wh = Self.zhWh.test(bare)
      let choice = (Self.zhAnotA.test(bare) && !truthTag) || bare.contains("还是")
      let weighs = truthTag && (Self.zhParticleEnd.test(han) || Self.zhTagShape.test(core))
      let yesNo = question || Self.zhQuestionEnd.test(bare) || weighs
      let tells = Self.zhNumber.test(bare) || Self.zhTime.test(bare) || Self.zhTells.contains { $0.test(bare) }
      let echo = yesNo && !wh && !choice && !tells && !Self.zhPerson.test(core) && (core.isEmpty || truthTag)
      self.asks = wh || choice || (yesNo && !echo)
      self.tells = tells
      self.echo = echo
      // Lengths in UTF-16 units, as the core counts them.
      let length = (han as NSString).length
      self.reacts = !(asks || tells) && length > 0
        && (Self.zhInterjection.test(han) || Self.zhResponse.test(han) || Self.zhRepetition.test(han) || (Self.zhLeadOne.test(han) && length <= 4))
      return
    }
    let lower = " \(trimmed.lowercased().replacingOccurrences(of: "’", with: "'").replacingOccurrences(of: "‘", with: "'")) "
    let words = lower.split { !($0.isASCII && ($0.isLetter || $0.isNumber)) && $0 != "'" }.map(String.init)
    let wh = Self.enWh.test(lower)
    let choice = question && Self.enOr.test(lower)
    let tells = Self.enTime.test(lower) || Self.enNumber.test(lower) || Self.enTells.contains { $0.test(lower) }
    let pronoun = words.contains { Self.enPronoun.test($0) }
    let free = words.filter { !Self.enAux.test($0) && !Self.enPronoun.test($0) && !Self.enInterjection.test($0) && !Self.enStance.test($0) }
    let bareEcho = free.isEmpty || (free.count == 1 && !pronoun && (Self.enInterjection.test(words[0]) || words.contains { Self.enStance.test($0) }))
    let echo = question && !wh && !choice && !tells && !words.isEmpty && words.count <= 3 && bareEcho
    self.asks = wh || choice || (question && !echo)
    self.tells = tells
    self.echo = echo
    self.reacts = !(asks || tells) && !words.isEmpty
      && (words.allSatisfy { Self.enInterjection.test($0) } || (words.count >= 2 && words.allSatisfy { $0 == words[0] })
        || (Self.enInterjection.test(words[0]) && words.count <= 3))
  }

  private static func re(_ pattern: String) -> NSRegularExpression {
    // The patterns are constants; a bad one is a programming error caught by the core tests.
    try! NSRegularExpression(pattern: pattern)
  }

  private static let strip = re("[\\s」』”\"’）)]+$")
  private static let zhTrailing = re("[。！!…，,？?]+$")
  private static let zhMarks = re("[\\s，,。.！!？?、…~～]+")
  private static let zhFinal = re("[吗呢么吧啊呀嘛哦啦]+$")
  private static let zhLead = re("^[嗯啊哦噢喔哇哎唉诶欸哟呦]+")
  private static let zhLeadOne = re("^[嗯啊哦噢喔哇哎唉诶欸哟呦]")
  private static let zhInterjection = re("^[嗯啊哦噢喔哇哈呀吧呢嘛啦哎唉诶欸哼嘿哟呦呐咯嘞呃喂]+$")
  private static let zhResponse = re("^(对|好|行|成|是|嗯)[的啊呀吧哦嘛]?$")
  private static let zhRepetition = re("^(.{1,2})\\1+$")
  private static let zhTruth = re("^(?:(?:不|没)?(?:真的?|假的?|是的?|对的?|可能|会))+$")
  private static let zhParticleEnd = re("[吗呢么吧啊呀嘛哦啦]$")
  private static let zhTagShape = re("真的?假|([\\u4e00-\\u9fff])[不没]\\1")
  private static let zhAnotA = re("([\\u4e00-\\u9fff])[不没]\\1")
  private static let zhQuestionEnd = re("[吗呢么]$")
  private static let zhWh = re("什么|谁|哪(?!$)|几|多少|怎么|为什么|怎样|啥|咋|多久|多长|多大|多远|干嘛")
  private static let zhPerson = re("[我你他她它咱]")
  private static let zhTime = re("今天|明天|昨天|后天|前天|今晚|明晚|昨晚|今早|明早|晚上|早上|上午|下午|中午|周末|星期|礼拜|周[一二三四五六日天]|现在|待会|等会|一会儿|以后|刚才|下次|上次|下个|上个")
  private static let zhNumber = re("[零〇一二两三四五六七八九十百千万半\\d]+(点|块|元|毛|号|天|次|分|岁|斤|个|楼|层|月|年|周|小时|钟头|分钟|百|千|万)")
  private static let zhTells = [
    re("(这|那|哪)(个|儿|里|边|件|些|位|次|种|张|本|家|间|天|瓶|杯|碗)"),
    re("(我|你|他|她|它|我们|你们|他们|咱们)的(?!天)"),
    re("在[\\u4e00-\\u9fff]"),
    re("[\\u4e00-\\u9fff](上|里|下面|里面|上面|旁边|那儿|这儿)$"),
    re("已经|还没|刚"),
    re("^(别|不要|不用)[\\u4e00-\\u9fff]"),
    re("^(我|你|他|她|我们|咱们)(来|去)[\\u4e00-\\u9fff]"),
    re("[\\u4e00-\\u9fff](?<![的是也都还就和跟死])(我|你|他|她)"),
    re("^(跟|和|同|给|向|往|从|离|除了)[\\u4e00-\\u9fff]"),
    re("^(我|你|他|她|我们|你们|他们|咱们)(妈|爸|哥|姐|弟|妹|爷|奶|姥|叔|姨|舅|儿子|女儿|老公|老婆|男朋友|女朋友|朋友|同事|老板|室友|同学|家)"),
    re("[\\u4e00-\\u9fff]过了"),
    re("[\\u4e00-\\u9fff]也(?!是|对|行|好|一样|这样|觉得)[\\u4e00-\\u9fff]"),
  ]
  private static let enWh = re("\\b(what|what's|whats|who|who's|whom|whose|which|when|when's|where|where's|why|how|how's)\\b")
  private static let enOr = re("\\bor\\b")
  private static let enTime = re("\\b(today|tomorrow|tonight|yesterday|now|later|morning|afternoon|evening|night|noon|weekend|week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday|o'clock|am|pm)\\b")
  private static let enNumber = re("\\b(\\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|hundred|thousand)\\b(?!\\s*(percent|%))")
  private static let enTells = [
    re("\\b(the|a|an)\\b"),
    re("(^|[^h]\\W|^\\W*)\\b(my|your|his|our|their)\\s+\\w"),
    re("\\b(mine|yours|hers|ours|theirs)\\b"),
    re("\\b(already|yet|never|still)\\b"),
    re("\\b(i'll|i will|we'll|we will|let me|i can't|i won't|i don't|i didn't)\\b"),
    re("\\b(don't|do not)\\s+\\w"),
    re("\\w+\\s+(him|them|us)\\b"),
    re("\\bnot\\s+(me|you|him|her|us|them|this|that|now|today|tomorrow|yet)\\b"),
    re("\\b(in|on|at|to|from|under|behind|near|into|until|before|after)\\s+(the|my|your|his|her|our|their|this|that|a|an|\\d|home|work|school)\\b"),
    re("\\b(?!(?:for|of|to|oh|poor|lucky|good|bless|me|you)\\b)[a-z']+\\s+(him|her|them|us|me)\\b"),
    re("\\b(after|before|until|till|since|with|without|in|on|at|under|behind|near|into|inside|outside|by|from|around)\\s+(?!(?:it|you|me|that|this|real|sure|course|god|all)\\b)[a-z0-9]"),
    re("\\b(upstairs|downstairs|inside|outside|home|nearby|abroad|somewhere|everywhere|elsewhere|once|twice|both|either|neither|none|half|everyone|everybody|someone|somebody|nobody|anyone|anybody)\\b"),
    re("\\b(?!(?:it|that|this|there|here|he|she|what|who|where|how|let|god)'s\\b)[a-z]+'s\\b"),
  ]
  private static let enAux = re("^(be|am|is|isn't|are|aren't|was|wasn't|were|weren't|do|does|doesn't|did|didn't|don't|have|has|hasn't|had|hadn't|haven't|can|can't|could|couldn't|will|won't|would|wouldn't|should|shouldn't|shall|may|might|must|not)$")
  private static let enPronoun = re("^(i|me|you|he|him|she|her|it|we|us|they|them|this|that|there|i'm|you're|he's|she's|it's|we're|they're|that's)$")
  private static let enStance = re("^[a-z]{3,}ly$")
  private static let enInterjection = re("^(oh|ohh|ah|ahh|aw|aww|wow|whoa|woah|ooh|oo|mm|mmm|hm|hmm|huh|uh|um|ugh|ew|eww|yikes|ha|haha|hahaha|heh|lol|lmao|mhm|mm-hm|mm-hmm|uh-huh|uh-oh|yeah|yea|yep|yup|yes|no|nope|nah|ok|okay|k|right|sure|alright|hey|oops|phew|gosh|geez|jeez|dang|damn|man|boy|dear)$")
}

private extension NSRegularExpression {
  func test(_ text: String) -> Bool {
    firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) != nil
  }

  func replace(_ text: String, with template: String = "") -> String {
    stringByReplacingMatches(in: text, range: NSRange(text.startIndex..., in: text), withTemplate: template)
  }
}
