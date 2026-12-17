const express=require("express");
const Goal=require("../models/goal");
const SavedPlan=require("../models/savedplan");
const {userauth}=require("../middlewares/auth");
const {HttpError}=require("../utils/errors");
const {validate}=require("../utils/validation");
const {goalSchema,todayQuerySchema,MAX_GOAL_DAYS,DAY_MS}=require("../agent/schemas");

const goalRouter=express.Router();
const planRouter=express.Router();

//get my goal, null if i havent set one
goalRouter.get("/",userauth,async(req,res)=>{
    res.json({goal:await Goal.findOne({user:req.user._id})});
});

//one goal per user so put replaces it
goalRouter.put("/",userauth,validate(goalSchema),async(req,res)=>{
    const days=(Date.parse(req.body.targetDate)-Date.parse(new Date().toISOString().slice(0,10)))/DAY_MS;
    //-1 so people ahead of utc can still pick their today
    if(days<-1||days>MAX_GOAL_DAYS){
        throw new HttpError(400,`targetDate must be in the future, within ${MAX_GOAL_DAYS} days`);
    }
    const goal=await Goal.findOneAndUpdate(
        {user:req.user._id},
        {...req.body,user:req.user._id},
        {upsert:true,returnDocument:"after",runValidators:true,setDefaultsOnInsert:true}
    );
    res.json({goal});
});

//the plan i approved last
planRouter.get("/active",userauth,async(req,res)=>{
    res.json({plan:await SavedPlan.findOne({user:req.user._id,active:true})});
});

//todays session from the active plan, session null means rest day
//the app sends its own date so the weekday is right in my timezone
planRouter.get("/today",userauth,async(req,res)=>{
    const result=todayQuerySchema.safeParse(req.query);
    if(!result.success) throw new HttpError(400,`date: ${result.error.issues[0].message}`);
    const {date}=result.data;

    //js has sunday as 0 but we want monday as 1
    const weekday=((new Date(date).getUTCDay()+6)%7)+1;
    const plan=await SavedPlan.findOne({user:req.user._id,active:true});
    const session=plan?.split.find((d)=>d.weekday===weekday)??null;

    res.json({date,weekday,plan:plan&&{_id:plan._id,title:plan.title},session});
});

module.exports={goalRouter,planRouter};
