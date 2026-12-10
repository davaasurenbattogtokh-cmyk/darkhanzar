// Business news sections. Shared by the server (validation) and the site (navigation).
export const newsCategories=[
 {id:'economy',label:'Эдийн засаг'},
 {id:'business',label:'Бизнес'},
 {id:'finance',label:'Санхүү, банк'},
 {id:'local',label:'Орон нутаг'},
 {id:'darkhan',label:'Дарханы мэдээлэл'},
 {id:'tech',label:'Технологи'},
 {id:'world',label:'Дэлхийд'},
 {id:'interview',label:'Ярилцлага'},
];
// Local news editors («Орон нутгийн мэдээллийн редактор») may write only in this section.
export const LOCAL_NEWS_CATEGORY='darkhan';
export const newsCategoryLabel=id=>newsCategories.find(c=>c.id===id)?.label||'Мэдээ';
