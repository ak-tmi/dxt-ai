// The seven report types from DXT360's Report Library. Each is a client deck in the brand's own look (see deck/): pages,
// PDF, PowerPoint and Google Slides.
export const REPORT_TEMPLATES = [
  // Used by My Data's "Generate report": the data is already narrowed to the active filters.
  { id: 'mydata', hidden: true, name: 'My Data report', description: 'A report on the mentions matching the current My Data filters.',
    prompt: 'Write a report on these filtered mentions: what they are about, how volume moved over the period, the sentiment split and what drives it, the sources and authors that matter most, and three recommendations for the PR team.' },
  { id: 'campaign', deck: true, name: 'Campaign Performance', description: 'What moved the conversation, what it earned, how you stand against competitors, and what to do next.' },
  { id: 'competitive', deck: true, name: 'Competitive Analysis', description: 'Where you lead, where a competitor gains, and which moves to answer.' },
  { id: 'industry', deck: true, name: 'Industry Trends', description: 'What the category talks about, what is rising, and where you have room.' },
  { id: 'social', deck: true, name: 'Social Media', description: 'What each channel earned, who drove it, when people respond, and what to post next.' },
  { id: 'mainstream', deck: true, name: 'Mainstream Media', description: 'How much coverage, which stories travelled, who ran them, and what to pitch next.' },
  { id: 'spokesperson', deck: true, name: 'Spokesperson & Figure', description: 'Who speaks for you and about you, and which subjects had no voice.' },
  { id: 'brand', deck: true, name: 'Brand & Content Effectiveness', description: 'Which messages, formats and posts earned attention: repeat, improve or stop.' },
];
