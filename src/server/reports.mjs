// The seven report types from DXT360's Report Library, written by the AI from the monitoring data.
export const REPORT_TEMPLATES = [
  // Used by My Data's "Generate report": the data is already narrowed to the active filters.
  { id: 'mydata', hidden: true, name: 'My Data report', description: 'A report on the mentions matching the current My Data filters.',
    prompt: 'Write a report on these filtered mentions: what they are about, how volume moved over the period, the sentiment split and what drives it, the sources and authors that matter most, and three recommendations for the PR team.' },
  { id: 'campaign', name: 'Campaign Performance', description: 'Volume, reach, sentiment and top sources for the selected campaigns.',
    prompt: 'Write a campaign performance report: overall volume and how it moved over the period, sentiment split, channel mix, the sources that drove coverage, and three recommendations.' },
  { id: 'competitive', name: 'Competitive Analysis', description: 'Share of voice and sentiment of each campaign side by side.',
    prompt: 'Write a competitive analysis: compare the campaigns by mention count (share of voice), sentiment and channel mix, call out where each one leads, and end with what the own brand should do next.' },
  { id: 'industry', name: 'Industry Trends', description: 'Themes and talking points rising across the category.',
    prompt: 'Write an industry trends report: the recurring themes in the mentions, which are growing, who is driving them, and what they mean for brands in this category.' },
  { id: 'social', name: 'Social Media', description: 'Social channels only: creators, engagement and conversation.',
    prompt: 'Write a social media report focused on X, Facebook, Instagram, TikTok and YouTube mentions: the most active and widest-reaching accounts, engagement, and the main conversation threads. If the data has few social mentions, say so.' },
  { id: 'mainstream', name: 'Mainstream Media', description: 'Online news, print, TV and radio coverage.',
    prompt: 'Write a mainstream media report focused on online media, print, TV and radio: the outlets covering the topic, the angle of coverage, and its tone.' },
  { id: 'spokesperson', name: 'Spokesperson & Figure', description: 'Who is quoted, how often and in what light.',
    prompt: 'Write a spokesperson and public figure report: the people quoted or named in the mentions, how often, in which outlets, and the tone around each. Only name people who appear in the data.' },
  { id: 'brand', name: 'Brand & Content Effectiveness', description: 'Which messages and formats landed best.',
    prompt: 'Write a brand and content effectiveness report: which messages, formats and channels earned the most reach and engagement, which fell flat, and what to repeat.' },
];
