//streak of one habit from the sorted YYYY-MM-DD strings it was ticked on
//rules
// planned day (habit.days) not ticked breaks the streak
// not planned day never breaks it and counts if i ticked it anyway
// today is still open, if planned and not ticked yet the streak carries from yesterday
//days are utc midnights so adding 24h always gives the next date

const DAY_MS=24*60*60*1000;

const toMs=(day)=>Date.parse(day);
const toDay=(ms)=>new Date(ms).toISOString().slice(0,10);

const computeStreaks=(doneDates,plannedDays,today)=>{
    if(doneDates.length===0) return{current:0,longest:0};

    const done=new Set(doneDates);
    const planned=new Set(plannedDays);
    const isPlanned=(ms)=>planned.has(new Date(ms).getUTCDay());

    //longest, first tick to today
    let longest=0;
    let run=0;
    for(let ms=toMs(doneDates[0]);ms<=toMs(today);ms+=DAY_MS){
        if(done.has(toDay(ms))){
            run++;
            longest=Math.max(longest,run);
        }
        else if(isPlanned(ms)){
            run=0;
        }
    }

    //current, from today back until a planned day was missed
    let current=0;
    const first=toMs(doneDates[0]);
    for(let ms=toMs(today);ms>=first;ms-=DAY_MS){
        if(done.has(toDay(ms))){
            current++;
        }
        else if(isPlanned(ms)&&ms!==toMs(today)){
            break;
        }
    }

    return{current,longest};
};

module.exports={computeStreaks};
