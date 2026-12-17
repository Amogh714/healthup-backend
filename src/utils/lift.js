//epley formula, 1 rep is the max itself
const epley1RM=(weight,reps)=>(reps<=1?weight:weight*(1+reps/30));

const round1=(n)=>Math.round(n*10)/10;
const DAY_MS=24*60*60*1000;
const MIN_SPAN_DAYS=7;

//sessions: [{date,e1rm}] oldest first, at least 2
//straight line through them (least squares) and then go forward
const projectLift=(sessions,daysAhead=28)=>{
    const t0=sessions[0].date.getTime();
    const xs=sessions.map((s)=>(s.date.getTime()-t0)/DAY_MS);
    const ys=sessions.map((s)=>s.e1rm);
    const n=xs.length;

    const meanX=xs.reduce((a,b)=>a+b,0)/n;
    const meanY=ys.reduce((a,b)=>a+b,0)/n;
    const varX=xs.reduce((a,x)=>a+(x-meanX)**2,0);
    const cov=xs.reduce((a,x,i)=>a+(x-meanX)*(ys[i]-meanY),0);

    //sessions inside one week say nothing about a trend, slope would blow up
    //so assume no change and flag it
    const lowConfidence=xs[n-1]<MIN_SPAN_DAYS;
    const slopePerDay=lowConfidence?0:cov/varX;
    const intercept=meanY-slopePerDay*meanX;

    const latest=ys[n-1];
    const projected=lowConfidence?latest:intercept+slopePerDay*(xs[n-1]+daysAhead);

    return{
        latest1RM:round1(latest),
        projected1RM:round1(Math.max(projected,0)),
        daysAhead,
        changePerWeek:round1(slopePerDay*7),
        lowConfidence,
    };
};

//stalled = best of last 3 sessions is less than 1% above the best before them
//under 4 sessions is too little to say
const PLATEAU_RECENT=3;
const PLATEAU_MIN_GAIN=0.01;

const detectPlateau=(sessions)=>{
    if(sessions.length<PLATEAU_RECENT+1) return{status:"insufficient_data",sessionsAnalysed:sessions.length};

    const recent=sessions.slice(-PLATEAU_RECENT).map((s)=>s.e1rm);
    const earlier=sessions.slice(0,-PLATEAU_RECENT).map((s)=>s.e1rm);
    const bestRecent=Math.max(...recent);
    const bestEarlier=Math.max(...earlier);

    return{
        status:bestRecent<bestEarlier*(1+PLATEAU_MIN_GAIN)?"stalled":"progressing",
        sessionsAnalysed:sessions.length,
        bestEarlier1RM:round1(bestEarlier),
        bestRecent1RM:round1(bestRecent),
        changePerWeek:sessions.length>=2?projectLift(sessions).changePerWeek:0,
    };
};

module.exports={epley1RM,projectLift,detectPlateau};
