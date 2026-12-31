export type TranslationSchema = {
  meta: {
    title: string;
    description: string;
  };
  hero: {
    heading: string;
    subheading: string;
    cta: string;
  };
  about: {
    heading: string;
    paragraphs: string[];
    cta: string;
  };
  projects: {
    github: string;
    githubSuffix: string;
  };
  selectedWork: {
    heading: string;
    paragraph: string;
    project: string;
    article: string;
    allProjects: string;
    allArticles: string;
    empty: string;
  };
  work: {
    metaTitle: string;
    metaDescription: string;
    heading: string;
    paragraph: string;
    empty: string;
    detail: {
      label: string;
      features: string;
      tech: string;
      live: string;
      repo: string;
      back: string;
      summary: string;
      challenge: string;
      role: string;
      solution: string;
      outcome: string;
      related: string;
      relatedProjects: string;
      relatedArticles: string;
    };
  };
  articles: {
    metaTitle: string;
    metaDescription: string;
    heading: string;
    paragraph: string;
    empty: string;
    readTime: string;
    readTimeLong: string;
    readArticle: string;
    updatedOn: string;
    allLanguages: string;
    filterLabel: string;
    medium: string;
    mediumSuffix: string;
    detail: {
      back: string;
    };
  };
  contact: {
    heading: string;
    paragraph: string;
    fallbackTitle: string;
    backHome: string;
    form: {
      firstName: string;
      lastName: string;
      email: string;
      phone: string;
      message: string;
      submit: string;
      success: string;
      error: string;
      errorUnavailable: string;
      rateLimit: string;
      rateLimitRetry: string;
      rateLimitSeconds: string;
      rateLimitOneSecond: string;
      rateLimitMinutes: string;
      rateLimitOneMinute: string;
      verificationRequired: string;
      verificationFailed: string;
      retryVerification: string;
      enableJavaScript: string;
      sending: string;
      invalid: string;
      company: string;
      website: string;
      subject: string;
      reason: string;
      reasonRecruitment: string;
      reasonCollaboration: string;
      reasonEvent: string;
      reasonInterview: string;
      reasonOther: string;
      consent1: string;
      consent2: string;
      privacy: string;
      fieldErrors: {
        required: string;
        tooLong: string;
        invalidEmail: string;
        invalidReason: string;
        consentRequired: string;
        invalid: string;
      };
    };
    autoreply: {
      subject: string;
      greeting: string;
      greetingSeparator: string;
      lead: string;
      yourMessage: string;
      closing: string;
      regards: string;
      separator: string;
      followMe: string;
      signatureName: string;
      signatureTitle: string;
    };
  };
  footer: {
    paragraph1: string;
    paragraph2: string;
    impressum: { name: string; href: string };
    disclaimer: { name: string; href: string };
    copyright: { name: string; href: string };
    privacy: { name: string; href: string };
    follow: string;
    mywork: string;
    notice: string;
    legal: { name: string; href: string };
  };
  navlinks: {
    sitename: string;
    about: { name: string; href: string };
    projects: { name: string; href: string };
    articles: { name: string; href: string };
    contact: { name: string; href: string };
    cv: { name: string; href: string };
  };
  cv: {
    metaTitle: string;
    metaDescription: string;
    photoUnselected: string;
    photoSelected: string;
    download: string;
    readingView: string;
    fileNoPhoto: string;
    fileWithPhoto: string;
  };
  impressum: {
    title: string;
    heading: string;
    responsible: string;
    email: string;
    menu: string;
    note: string;
    noteAfter: string;
    form: { name: string; href: string };
  };
  sectionNav: {
    label: string;
  };
  ui: {
    home: string;
    toggleMenu: string;
    changeLanguage: string;
    language: string;
    backToTop: string;
    showPhotoTitle: string;
    lightboxClose: string;
    lightboxDialog: string;
    viewProject: string;
    imagePreview: string;
    heroImage: string;
    skipToContent: string;
  };
  seo: {
    home: string;
    projects: string;
    articles: string;
    cv: string;
    legal: string;
    caseStudy: string;
    article: string;
    project: string;
    projectsDescription: string;
    personDescription: string;
    personKnowsAbout: string[];
    personAbout: string;
    organizationDescription: string;
    siteNavigation: string[];
    imageAlt: string;
  };
  notFound: { heading: string; home: string };
};
