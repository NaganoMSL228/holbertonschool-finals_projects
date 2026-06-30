const fs = require('fs');
const path = require('path');

const newJobs = `const defaultJobs = [
  // Tech & Développement
  { title: "Développeur Frontend React", company: "Nova Digital", location: "Paris", contract: "CDI", salary: "38k - 48k EUR" },
  { title: "Développeur Backend Node.js", company: "TechCore", location: "Lyon", contract: "CDI", salary: "42k - 52k EUR" },
  { title: "Full Stack Developer", company: "CloudBase", location: "Remote", contract: "CDI", salary: "45k - 55k EUR" },
  { title: "Senior React Developer", company: "PixelWorks", location: "Paris", contract: "CDI", salary: "50k - 65k EUR" },
  { title: "Python Developer", company: "DataViz", location: "Toulouse", contract: "CDI", salary: "40k - 50k EUR" },
  { title: "DevOps Engineer", company: "CloudOps", location: "Remote", contract: "CDI", salary: "48k - 60k EUR" },
  { title: "Mobile Developer iOS", company: "AppCore", location: "Paris", contract: "CDI", salary: "42k - 52k EUR" },
  { title: "Mobile Developer Android", company: "AppCore", location: "Remote", contract: "CDI", salary: "41k - 51k EUR" },
  { title: "Software Architect", company: "TechConsult", location: "Paris", contract: "CDI", salary: "60k - 75k EUR" },
  { title: "Web Developer PHP", company: "WebPro", location: "Bordeaux", contract: "CDI", salary: "35k - 45k EUR" },
  
  // Data & IA
  { title: "Data Analyst Junior", company: "InsightPro", location: "Remote", contract: "CDI", salary: "34k - 42k EUR" },
  { title: "Senior Data Scientist", company: "AILab", location: "Paris", contract: "CDI", salary: "55k - 70k EUR" },
  { title: "Machine Learning Engineer", company: "DeepAI", location: "Remote", contract: "CDI", salary: "50k - 65k EUR" },
  { title: "Data Engineer", company: "BigData Inc", location: "Lyon", contract: "CDI", salary: "46k - 56k EUR" },
  { title: "BI Analyst", company: "BusinessIQ", location: "Paris", contract: "CDI", salary: "40k - 50k EUR" },
  { title: "Analytics Specialist", company: "DataStudio", location: "Nantes", contract: "CDI", salary: "36k - 45k EUR" },
  
  // Design & UX
  { title: "UI/UX Designer", company: "CreativeStudio", location: "Paris", contract: "CDI", salary: "35k - 45k EUR" },
  { title: "Graphic Designer", company: "BrandDesign", location: "Remote", contract: "CDI", salary: "30k - 40k EUR" },
  { title: "Senior UX Designer", company: "UserCentric", location: "Paris", contract: "CDI", salary: "45k - 58k EUR" },
  { title: "Web Designer", company: "DigitalArt", location: "Lyon", contract: "CDI", salary: "32k - 42k EUR" },
  
  // Marketing & Ventes
  { title: "Responsable Marketing", company: "BlueMarket", location: "Marseille", contract: "CDI", salary: "38k - 48k EUR" },
  { title: "Marketing Manager", company: "GrowthCo", location: "Paris", contract: "CDI", salary: "40k - 52k EUR" },
  { title: "Community Manager", company: "SocialBuzz", location: "Remote", contract: "CDI", salary: "28k - 36k EUR" },
  { title: "Brand Manager", company: "LuxeBrand", location: "Paris", contract: "CDI", salary: "42k - 54k EUR" },
  { title: "Digital Marketing Specialist", company: "OnlineGrowth", location: "Remote", contract: "CDI", salary: "32k - 42k EUR" },
  { title: "SEO Specialist", company: "SearchPro", location: "Toulouse", contract: "CDI", salary: "30k - 40k EUR" },
  { title: "Content Manager", company: "ContentCraft", location: "Remote", contract: "CDI", salary: "29k - 38k EUR" },
  { title: "Account Manager", company: "SalesForce", location: "Paris", contract: "CDI", salary: "35k - 48k EUR" },
  
  // Support & Administration
  { title: "Technicien Support IT", company: "HelpNet", location: "Lyon", contract: "CDD", salary: "26k - 32k EUR" },
  { title: "IT Support Specialist", company: "ITHelp", location: "Nantes", contract: "CDI", salary: "28k - 35k EUR" },
  { title: "System Administrator", company: "InfraTech", location: "Paris", contract: "CDI", salary: "38k - 48k EUR" },
  { title: "Help Desk Manager", company: "TechSupport", location: "Paris", contract: "CDI", salary: "36k - 46k EUR" },
  { title: "Administrative Assistant", company: "AdminPro", location: "Bordeaux", contract: "CDI", salary: "24k - 30k EUR" },
  { title: "Receptionist", company: "HRConsult", location: "Paris", contract: "CDI", salary: "22k - 28k EUR" },
  
  // RH & Recrutement
  { title: "Responsable RH", company: "HRManagement", location: "Paris", contract: "CDI", salary: "40k - 52k EUR" },
  { title: "Chargé de Recrutement", company: "TalentHunt", location: "Remote", contract: "CDI", salary: "30k - 40k EUR" },
  { title: "HR Business Partner", company: "PeopleCo", location: "Paris", contract: "CDI", salary: "42k - 54k EUR" },
  { title: "Gestionnaire Paie", company: "PayrollPro", location: "Nantes", contract: "CDI", salary: "28k - 36k EUR" },
  
  // Finance & Comptabilité
  { title: "Comptable", company: "Accounting360", location: "Bordeaux", contract: "CDI", salary: "32k - 42k EUR" },
  { title: "Senior Accountant", company: "FinanceCore", location: "Paris", contract: "CDI", salary: "40k - 52k EUR" },
  { title: "Financial Analyst", company: "FinanceDesk", location: "Remote", contract: "CDI", salary: "38k - 48k EUR" },
  { title: "Controller Financier", company: "FinanceCtrl", location: "Paris", contract: "CDI", salary: "45k - 58k EUR" },
  { title: "Trésorier", company: "TreasuryPro", location: "Paris", contract: "CDI", salary: "42k - 54k EUR" },
  
  // Ventes & Commercial
  { title: "Commercial B2B", company: "SalesPro", location: "Paris", contract: "CDI", salary: "30k - 45k EUR" },
  { title: "Business Development Manager", company: "GrowthEngine", location: "Remote", contract: "CDI", salary: "45k - 60k EUR" },
  { title: "Sales Director", company: "SalesLeadership", location: "Paris", contract: "CDI", salary: "55k - 75k EUR" },
  { title: "Account Executive", company: "EnterpriseSales", location: "Paris", contract: "CDI", salary: "40k - 55k EUR" },
  
  // Logistique & Transport
  { title: "Responsable Logistique", company: "LogisticPro", location: "Lyon", contract: "CDI", salary: "38k - 48k EUR" },
  { title: "Chef de Projet Logistique", company: "SupplyChain", location: "Nantes", contract: "CDI", salary: "40k - 52k EUR" },
  { title: "Chauffeur Livreur", company: "DeliveryPlus", location: "Marseille", contract: "CDD", salary: "1800 - 2200 EUR/mois" },
  
  // Qualité & Projet
  { title: "Chef de Projet", company: "ProjectLeads", location: "Paris", contract: "CDI", salary: "42k - 54k EUR" },
  { title: "Quality Assurance Manager", company: "QualityFirst", location: "Remote", contract: "CDI", salary: "40k - 50k EUR" },
  { title: "SCRUM Master", company: "AgilePro", location: "Remote", contract: "CDI", salary: "42k - 54k EUR" },
  { title: "Product Manager", company: "ProductLeads", location: "Paris", contract: "CDI", salary: "50k - 65k EUR" },
  
  // Conseil & Stratégie
  { title: "Business Consultant", company: "ConsultPro", location: "Paris", contract: "CDI", salary: "45k - 60k EUR" },
  { title: "Strategy Director", company: "StrategyCo", location: "Paris", contract: "CDI", salary: "60k - 80k EUR" },
  { title: "Management Consultant", company: "McKinsey-like", location: "Remote", contract: "CDI", salary: "50k - 70k EUR" },
  
  // Ressources & Spécialisé
  { title: "Responsable Marketing", company: "BlueMarket", location: "Marseille", contract: "Freelance", salary: "450 EUR / jour" },
  { title: "Consultant Freelance IT", company: "TechFreelance", location: "Remote", contract: "Freelance", salary: "500 EUR / jour" },
  { title: "Chef de Projet Web", company: "WebProject", location: "Remote", contract: "Freelance", salary: "550 EUR / jour" },
  { title: "Consultant UX/UI", company: "DesignConsult", location: "Remote", contract: "Freelance", salary: "600 EUR / jour" },
  { title: "Copywriter", company: "ContentAgency", location: "Remote", contract: "Freelance", salary: "400 EUR / jour" },
  { title: "SEO Consultant", company: "SEOExpert", location: "Remote", contract: "Freelance", salary: "450 EUR / jour" },
];`;

const serverPath = '/home/nagano/holbertonschcool-finals_projects/backend/server.js';
let content = fs.readFileSync(serverPath, 'utf-8');

// Find and replace the defaultJobs array
const jobsStartIdx = content.indexOf('const defaultJobs = [');
const jobsEndIdx = content.indexOf('];', jobsStartIdx) + 2;

if (jobsStartIdx !== -1) {
  const newContent = content.substring(0, jobsStartIdx) + newJobs + content.substring(jobsEndIdx);
  fs.writeFileSync(serverPath, newContent);
  console.log('✅ Jobs updated successfully!');
} else {
  console.log('❌ Could not find defaultJobs array');
}
