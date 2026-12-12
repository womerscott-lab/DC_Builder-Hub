'use strict';

// Dollars in thousands. Table CA-3 is the agency total. Appendix B identifies
// DDOT's Maintenance and Local Street Maintenance lines within that total.
const capitalTotals = {2027:2948408, 2028:2710053};
const capitalUses = [
  ['DDOT other capital work','#1765dc',642066,596064],
  ['DC Public Schools','#19a78e',565281,536332],
  ['DC contribution to Metro','#8c56d4',374259,483400],
  ['Planning & economic development','#ed8b31',310272,134612],
  ['DDOT capital maintenance','#219fc6',130737,115427],
  ['RFK campus infrastructure','#db5a89',125000,125000],
  ['General Services','#414a9b',122329,76710],
  ['Parks & recreation','#86a530',95177,83853]
];
const budgetYears = document.getElementById('budget-years');
const budgetChart = document.getElementById('budget-chart');
const budgetLegend = document.getElementById('budget-legend');
const yearButtons = [...budgetYears.querySelectorAll('button')];

function drawBudget(year) {
  const total = capitalTotals[year];
  const uses = capitalUses.map(([name,color,approved,planned])=>[name,color,year==='2027'?approved:planned]);
  const displayedUses = uses.reduce((sum,[,,value])=>sum+value,0);
  uses.push(['Other agencies & programs','#627289',total-displayedUses]);
  let share = 0;
  const slices = [];
  budgetLegend.replaceChildren(...uses.map(([name,color,value])=>{
    const percent = value/total*100;
    slices.push(color+' '+share+'% '+Math.min(100,share+percent)+'%');
    share += percent;
    const row = document.createElement('li');
    const label = document.createElement('span');
    label.className = 'budget-category';
    label.style.setProperty('--slice',color);
    label.textContent = name;
    const amount = document.createElement('strong');
    amount.textContent = '$'+(value/1000).toFixed(1)+'M';
    const portion = document.createElement('span');
    portion.textContent = percent.toFixed(1)+'%';
    row.append(label,amount,portion);
    return row;
  }));
  budgetChart.style.setProperty('--slices','conic-gradient('+slices.join(', ')+')');
  document.getElementById('budget-total').textContent = '$'+(total/1e6).toFixed(2)+'B';
  document.getElementById('budget-year-label').textContent = 'FY '+year;
  document.getElementById('budget-caption').textContent =
    'FY '+year+' '+(year === '2027'?'approved':'planned')+' District capital uses · $'+(total/1e6).toFixed(2)+' billion';
  yearButtons.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.year===year)));
}

yearButtons.forEach(button=>button.addEventListener('click',()=>drawBudget(button.dataset.year)));
drawBudget('2027');
budgetChart.hidden = false;
budgetYears.hidden = false;
