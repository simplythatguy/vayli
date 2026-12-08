package com.margelo.nitro.app.liveinterpreter.core

/**
 * What a short line's own grammar says: the learning core's `lineForm` (src/core/ack.ts, S6) and
 * LineForm.swift. Question words, particles and marks, auxiliaries, pronouns, truth words, numbers with
 * a unit, time words, places, demonstratives and possessives are closed grammatical classes; there is no
 * list of reactions. `asks`: a question word, a choice, or a yes/no question with content of its own.
 * `tells`: it names something. `echo`: a yes/no question with no content of its own (really? 是吗？),
 * decided by behaviour, not by form. `reacts`: a reaction by form alone, with no meaning check needed
 * (interjections and response words, a repetition, a short line led by an interjection); never with
 * `turn`. A short line that is neither ("her phone died", 外卖到了) is for a meaning check; with none it
 * is a turn (the core's rule S7).
 */
class LineForm(text: String, family: String) {
  val asks: Boolean
  val tells: Boolean
  val echo: Boolean
  val reacts: Boolean
  val turn: Boolean get() = asks || tells

  init {
    val trimmed = STRIP.replace(text.trim(), "")
    val question = trimmed.endsWith("?") || trimmed.endsWith("？")
    if (family == "zh") {
      val bare = ZH_TRAILING.replace(trimmed, "")
      val han = ZH_MARKS.replace(bare, "")
      val core = ZH_LEAD.replace(ZH_FINAL.replace(han, ""), "")
      val truthTag = ZH_TRUTH.matches(core)
      val wh = ZH_WH.containsMatchIn(bare)
      val choice = (ZH_A_NOT_A.containsMatchIn(bare) && !truthTag) || bare.contains("还是")
      val weighs = truthTag && (ZH_PARTICLE_END.containsMatchIn(han) || ZH_TAG_SHAPE.containsMatchIn(core))
      val yesNo = question || ZH_QUESTION_END.containsMatchIn(bare) || weighs
      val tellsNow = ZH_NUMBER.containsMatchIn(bare) || ZH_TIME.containsMatchIn(bare) || ZH_TELLS.any { it.containsMatchIn(bare) }
      val echoNow = yesNo && !wh && !choice && !tellsNow && !ZH_PERSON.containsMatchIn(core) && (core.isEmpty() || truthTag)
      asks = wh || choice || (yesNo && !echoNow)
      tells = tellsNow
      echo = echoNow
      reacts = !(asks || tells) && han.isNotEmpty() &&
        (ZH_INTERJECTION.matches(han) || ZH_RESPONSE.matches(han) || ZH_REPETITION.matches(han) || (ZH_LEAD_ONE.containsMatchIn(han) && han.length <= 4))
    } else {
      val lower = " ${trimmed.lowercase().replace('’', '\'').replace('‘', '\'')} "
      val words = lower.split(Regex("[^a-z0-9']+")).filter { it.isNotEmpty() }
      val wh = EN_WH.containsMatchIn(lower)
      val choice = question && EN_OR.containsMatchIn(lower)
      val tellsNow = EN_TIME.containsMatchIn(lower) || EN_NUMBER.containsMatchIn(lower) || EN_TELLS.any { it.containsMatchIn(lower) }
      val pronoun = words.any { EN_PRONOUN.matches(it) }
      val free = words.filter { !EN_AUX.matches(it) && !EN_PRONOUN.matches(it) && !EN_INTERJECTION.matches(it) && !EN_STANCE.matches(it) }
      val bareEcho = free.isEmpty() || (free.size == 1 && !pronoun && (EN_INTERJECTION.matches(words[0]) || words.any { EN_STANCE.matches(it) }))
      val echoNow = question && !wh && !choice && !tellsNow && words.isNotEmpty() && words.size <= 3 && bareEcho
      asks = wh || choice || (question && !echoNow)
      tells = tellsNow
      echo = echoNow
      reacts = !(asks || tells) && words.isNotEmpty() &&
        (words.all { EN_INTERJECTION.matches(it) } || (words.size >= 2 && words.all { it == words[0] }) || (EN_INTERJECTION.matches(words[0]) && words.size <= 3))
    }
  }

  private companion object {
    val STRIP = Regex("[\\s」』”\"’）)]+$")
    val ZH_TRAILING = Regex("[。！!…，,？?]+$")
    val ZH_MARKS = Regex("[\\s，,。.！!？?、…~～]+")
    val ZH_FINAL = Regex("[吗呢么吧啊呀嘛哦啦]+$")
    val ZH_LEAD = Regex("^[嗯啊哦噢喔哇哎唉诶欸哟呦]+")
    val ZH_LEAD_ONE = Regex("^[嗯啊哦噢喔哇哎唉诶欸哟呦]")
    val ZH_INTERJECTION = Regex("[嗯啊哦噢喔哇哈呀吧呢嘛啦哎唉诶欸哼嘿哟呦呐咯嘞呃喂]+")
    val ZH_RESPONSE = Regex("(对|好|行|成|是|嗯)[的啊呀吧哦嘛]?")
    val ZH_REPETITION = Regex("(.{1,2})\\1+")
    val ZH_TRUTH = Regex("(?:(?:不|没)?(?:真的?|假的?|是的?|对的?|可能|会))+")
    val ZH_PARTICLE_END = Regex("[吗呢么吧啊呀嘛哦啦]$")
    val ZH_TAG_SHAPE = Regex("真的?假|([\\u4e00-\\u9fff])[不没]\\1")
    val ZH_A_NOT_A = Regex("([\\u4e00-\\u9fff])[不没]\\1")
    val ZH_QUESTION_END = Regex("[吗呢么]$")
    val ZH_WH = Regex("什么|谁|哪(?!$)|几|多少|怎么|为什么|怎样|啥|咋|多久|多长|多大|多远|干嘛")
    val ZH_PERSON = Regex("[我你他她它咱]")
    val ZH_TIME = Regex("今天|明天|昨天|后天|前天|今晚|明晚|昨晚|今早|明早|晚上|早上|上午|下午|中午|周末|星期|礼拜|周[一二三四五六日天]|现在|待会|等会|一会儿|以后|刚才|下次|上次|下个|上个")
    val ZH_NUMBER = Regex("[零〇一二两三四五六七八九十百千万半\\d]+(点|块|元|毛|号|天|次|分|岁|斤|个|楼|层|月|年|周|小时|钟头|分钟|百|千|万)")
    val ZH_TELLS = listOf(
      Regex("(这|那|哪)(个|儿|里|边|件|些|位|次|种|张|本|家|间|天|瓶|杯|碗)"),
      Regex("(我|你|他|她|它|我们|你们|他们|咱们)的(?!天)"),
      Regex("在[\\u4e00-\\u9fff]"),
      Regex("[\\u4e00-\\u9fff](上|里|下面|里面|上面|旁边|那儿|这儿)$"),
      Regex("已经|还没|刚"),
      Regex("^(别|不要|不用)[\\u4e00-\\u9fff]"),
      Regex("^(我|你|他|她|我们|咱们)(来|去)[\\u4e00-\\u9fff]"),
      // Round 2 (src/core/ack.ts): someone it is about as an object, company or direction, someone's family or circle,
      // an experience done, someone else doing it too.
      Regex("[\\u4e00-\\u9fff](?<![的是也都还就和跟死])(我|你|他|她)"),
      Regex("^(跟|和|同|给|向|往|从|离|除了)[\\u4e00-\\u9fff]"),
      Regex("^(我|你|他|她|我们|你们|他们|咱们)(妈|爸|哥|姐|弟|妹|爷|奶|姥|叔|姨|舅|儿子|女儿|老公|老婆|男朋友|女朋友|朋友|同事|老板|室友|同学|家)"),
      Regex("[\\u4e00-\\u9fff]过了"),
      Regex("[\\u4e00-\\u9fff]也(?!是|对|行|好|一样|这样|觉得)[\\u4e00-\\u9fff]"),
    )
    val EN_WH = Regex("\\b(what|what's|whats|who|who's|whom|whose|which|when|when's|where|where's|why|how|how's)\\b")
    val EN_OR = Regex("\\bor\\b")
    val EN_TIME = Regex("\\b(today|tomorrow|tonight|yesterday|now|later|morning|afternoon|evening|night|noon|weekend|week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday|o'clock|am|pm)\\b")
    val EN_NUMBER = Regex("\\b(\\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|hundred|thousand)\\b(?!\\s*(percent|%))")
    val EN_TELLS = listOf(
      Regex("\\b(the|a|an)\\b"),
      Regex("(^|[^h]\\W|^\\W*)\\b(my|your|his|our|their)\\s+\\w"),
      Regex("\\b(mine|yours|hers|ours|theirs)\\b"),
      Regex("\\b(already|yet|never|still)\\b"),
      Regex("\\b(i'll|i will|we'll|we will|let me|i can't|i won't|i don't|i didn't)\\b"),
      Regex("\\b(don't|do not)\\s+\\w"),
      Regex("\\w+\\s+(him|them|us)\\b"),
      Regex("\\bnot\\s+(me|you|him|her|us|them|this|that|now|today|tomorrow|yet)\\b"),
      Regex("\\b(in|on|at|to|from|under|behind|near|into|until|before|after)\\s+(the|my|your|his|her|our|their|this|that|a|an|\\d|home|work|school)\\b"),
      // Round 2 (src/core/ack.ts): someone as an object, a phrase of time, place or company, a place or quantity word, someone named.
      Regex("\\b(?!(?:for|of|to|oh|poor|lucky|good|bless|me|you)\\b)[a-z']+\\s+(him|her|them|us|me)\\b"),
      Regex("\\b(after|before|until|till|since|with|without|in|on|at|under|behind|near|into|inside|outside|by|from|around)\\s+(?!(?:it|you|me|that|this|real|sure|course|god|all)\\b)[a-z0-9]"),
      Regex("\\b(upstairs|downstairs|inside|outside|home|nearby|abroad|somewhere|everywhere|elsewhere|once|twice|both|either|neither|none|half|everyone|everybody|someone|somebody|nobody|anyone|anybody)\\b"),
      Regex("\\b(?!(?:it|that|this|there|here|he|she|what|who|where|how|let|god)'s\\b)[a-z]+'s\\b"),
    )
    val EN_AUX = Regex("be|am|is|isn't|are|aren't|was|wasn't|were|weren't|do|does|doesn't|did|didn't|don't|have|has|hasn't|had|hadn't|haven't|can|can't|could|couldn't|will|won't|would|wouldn't|should|shouldn't|shall|may|might|must|not")
    val EN_PRONOUN = Regex("i|me|you|he|him|she|her|it|we|us|they|them|this|that|there|i'm|you're|he's|she's|it's|we're|they're|that's")
    val EN_STANCE = Regex("[a-z]{3,}ly")
    val EN_INTERJECTION = Regex("oh|ohh|ah|ahh|aw|aww|wow|whoa|woah|ooh|oo|mm|mmm|hm|hmm|huh|uh|um|ugh|ew|eww|yikes|ha|haha|hahaha|heh|lol|lmao|mhm|mm-hm|mm-hmm|uh-huh|uh-oh|yeah|yea|yep|yup|yes|no|nope|nah|ok|okay|k|right|sure|alright|hey|oops|phew|gosh|geez|jeez|dang|damn|man|boy|dear")
  }
}
