// The household conversation turns (src/core/__tests__/fixtures/household-conversations.ts) that the chunker splits
// into more than one chunk, as pieces of what was said with their translation, checked by hand (round 5B): each turn's
// pieces join back to its text and translation exactly. With them the alignment check knows the right pair for every
// chunk of the conversations too, not only that it starts and ends on a clause. A turn not listed is one chunk.
export const CONVERSATION_PIECES: Readonly<Record<string, readonly (readonly [said: string, translation: string])[]>> = {
  'conversation 1 1': [
    ["你回来了！", "You're back!"],
    ["今天累不累？", "Are you tired today?"],
  ],
  'conversation 1 3': [
    ["我做了红烧肉，做多了，", "I made braised pork, I made too much,"],
    ["你要不要吃一点？", "do you want some?"],
  ],
  'conversation 1 5': [
    ["好，我给你拿个碗。", "OK, I'll get you a bowl."],
    ["米饭在电饭锅里，你自己盛吧。", "The rice is in the rice cooker, help yourself."],
  ],
  'conversation 1 7': [
    ["不客气。好吃吗？", "You're welcome. Is it good?"],
    ["会不会太咸？", "Is it too salty?"],
  ],
  'conversation 1 9': [
    ["那就好。我妈妈教我的，", "Good. My mom taught me,"],
    ["她做得比我好吃多了。", "hers is much better than mine."],
  ],
  'conversation 1 11': [
    ["可以啊，周末我们一起做。", "Sure, we can make it together on the weekend."],
    ["你要先去超市买五花肉。", "You need to buy pork belly at the supermarket first."],
  ],
  'conversation 1 15': [
    ["对了，冰箱里的牛奶好像过期了，", "By the way, the milk in the fridge seems to have expired,"],
    ["你别喝了。", "don't drink it."],
  ],
  'conversation 1 17': [
    ["没事。我明天去买新的，", "No problem. I'll buy new milk tomorrow,"],
    ["你还要别的东西吗？", "do you need anything else?"],
  ],
  'conversation 1 19': [
    ["好的，鸡蛋和面包。", "OK, eggs and bread."],
    ["还有水果吗？", "Any fruit?"],
  ],
  'conversation 1 21': [
    ["行，我记下来了。", "OK, I've written it down."],
    ["你吃完把碗放水池里就行，", "When you finish, just put the bowl in the sink,"],
    ["我等会儿洗。", "I'll wash it later."],
  ],
  'conversation 1 25': [
    ["哈哈，这个规矩不错。", "Haha, that's a good rule."],
    ["以后就这样吧。", "Let's do it like this from now on."],
  ],
  'conversation 2 3': [
    ["星期六早上我要打扫厨房和客厅，", "On Saturday morning I want to clean the kitchen and living room"],
    ["因为地板真的有点脏了。", "because the floor is really a bit dirty."],
  ],
  'conversation 2 4': [
    ["I can help.", "我可以帮忙。"],
    ["What should I do?", "我应该做什么？"],
  ],
  'conversation 2 5': [
    ["你能不能打扫一下卫生间？", "Could you clean the bathroom?"],
    ["厕所和洗手池都要洗。", "Both the toilet and the sink need washing."],
  ],
  'conversation 2 7': [
    ["有，在阳台的柜子里。", "Yes, in the cabinet on the balcony."],
    ["手套也在那里。", "The gloves are there too."],
  ],
  'conversation 2 9': [
    ["垃圾要分类，厨余垃圾放绿色的桶，", "Trash has to be sorted, food waste goes in the green bin,"],
    ["其他的放灰色的。", "everything else in the grey one."],
  ],
  'conversation 2 11': [
    ["每天晚上七点到九点，", "Every evening from seven to nine,"],
    ["楼下有人检查。", "someone checks downstairs."],
  ],
  'conversation 2 13': [
    ["是啊，放错了会被说。", "Yes, if you put it in the wrong one you get told off."],
    ["上次我就被阿姨说了。", "Last time the auntie told me off."],
  ],
  'conversation 2 15': [
    ["还有，洗衣机最近有点问题，", "Also, the washing machine has had a problem recently,"],
    ["洗完衣服有味道。", "the clothes smell after washing."],
  ],
  'conversation 2 17': [
    ["我已经发微信给他了，", "I already sent him a WeChat message,"],
    ["他说下个星期派人来修。", "he said he would send someone next week to fix it."],
  ],
  'conversation 2 19': [
    ["也可以去楼下的洗衣房，", "You can also go to the laundromat downstairs,"],
    ["一次十块钱。", "ten yuan a time."],
  ],
  'conversation 2 20': [
    ["That is cheap.", "挺便宜的。"],
    ["Thanks.", "谢谢。"],
  ],
  'conversation 2 21': [
    ["对了，这个月的电费有点高，", "By the way, this month's electricity bill is a bit high,"],
    ["可能是空调开太久了。", "maybe the air conditioner was on too long."],
  ],
  'conversation 2 23': [
    ["没关系，晚上可以开睡眠模式，", "It's fine, at night you can use sleep mode,"],
    ["会省一点电。", "it saves a bit of electricity."],
  ],
  'conversation 2 24': [
    ["I did not know that.", "我不知道。"],
    ["I will try.", "我会试试。"],
  ],
  'conversation 2 25': [
    ["遥控器上有一个月亮的按钮，", "There is a moon button on the remote,"],
    ["按一下就行。", "just press it."],
  ],
  'conversation 2 27': [
    ["好，那我们星期六九点开始打扫，", "OK, so we'll start cleaning at nine on Saturday,"],
    ["可以吗？", "is that OK?"],
  ],
  'conversation 3 1': [
    ["你有空吗？", "Do you have a moment?"],
    ["我们算一下这个月的钱。", "Let's work out this month's money."],
  ],
  'conversation 3 3': [
    ["房租是四千，我们一人两千。", "The rent is four thousand, two thousand each."],
    ["房东说十五号以前交。", "The landlord said to pay before the fifteenth."],
  ],
  'conversation 3 5': [
    ["直接转给房东就行，", "Just transfer it to the landlord directly,"],
    ["我把他的账号发给你。", "I'll send you his account."],
  ],
  'conversation 3 7': [
    ["电费三百二，水费八十，", "Electricity is three hundred twenty, water eighty,"],
    ["网费一百，一共五百。", "internet one hundred, five hundred in total."],
  ],
  'conversation 3 11': [
    ["收到了，谢谢。", "Got it, thanks."],
    ["下个月网费可能会涨。", "The internet fee might go up next month."],
  ],
  'conversation 3 13': [
    ["他们说要换新的套餐，", "They said they are switching to a new plan,"],
    ["速度快一点，但是贵二十块。", "a bit faster, but twenty yuan more."],
  ],
  'conversation 3 17': [
    ["那我就跟他们说换吧。", "Then I'll tell them to switch."],
    ["你同意吗？", "Do you agree?"],
  ],
  'conversation 3 21': [
    ["大概三四天，她睡我房间，", "About three or four days, she'll sleep in my room"],
    ["我睡沙发。", "and I'll sleep on the sofa."],
  ],
  'conversation 3 26': [
    ["Happy to help.", "很乐意帮忙。"],
    ["And she can teach me Chinese.", "她也可以教我中文。"],
  ],
  'conversation 4 9': [
    ["一共六十八，有满减，", "Sixty-eight in total, there's a discount,"],
    ["很便宜。", "very cheap."],
  ],
  'conversation 4 11': [
    ["不用不用，上次你请了，", "No no, you treated last time,"],
    ["这次我来。", "this time it is on me."],
  ],
  'conversation 4 13': [
    ["外卖大概四十分钟到，", "The takeout will arrive in about forty minutes,"],
    ["我们先看个电影吧。", "let's watch a movie first."],
  ],
  'conversation 4 15': [
    ["最近有一个很火的喜剧，", "There's a really popular comedy recently,"],
    ["听说很好笑。", "I heard it is very funny."],
  ],
  'conversation 4 17': [
    ["有，中英文字幕都有，", "Yes, it has both Chinese and English subtitles,"],
    ["你可以学中文。", "you can learn Chinese."],
  ],
  'conversation 4 27': [
    ["筷子在第二个抽屉里，", "Chopsticks are in the second drawer,"],
    ["盘子在上面的柜子。", "plates are in the upper cabinet."],
  ],
}
