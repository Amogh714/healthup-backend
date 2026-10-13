const express = require("express");
const bcrypt = require("bcrypt");
const validator = require("validator");
const { User } = require("../models/user");
const Workout = require("../models/workout");
const Habit = require("../models/habit");
const HabitLog = require("../models/habitlog");
const { userauth } = require("../middlewares/auth");
const { HttpError } = require("../utils/errors");
const { updateProfileValidation } = require("../utils/validation");

const userRouter = express.Router();

// userauth has already put the logged-in user on req.user, so none of these
// need an id in the URL or a second lookup.

//must match the options in authrouter.js, or the browser may keep the cookies
const options={
    httpOnly:true,
    secure:true
}

//never send the hashed password or the refresh token hash back
const safeUser = (user) => {
    const { password, refreshtoken, ...rest } = user.toObject();
    return rest;
};

//get the logged in user's profile
userRouter.get("/profile",userauth,async(req,res)=>{
    res.json(safeUser(req.user));
})

//edit profile: firstName, lastName, age, gender (not emailId or password)
userRouter.patch("/profile",userauth,async(req,res)=>{
    if(!updateProfileValidation(req)){
        throw new HttpError(400,"Invalid fields in body request");
    }
    const user=req.user;
    Object.assign(user,req.body);
    try{
        //save (unlike findByIdAndUpdate) runs the schema rules on the changed fields
        await user.save();
    }catch(err){
        if(err.name==="ValidationError"){
            throw new HttpError(400,Object.values(err.errors)[0].message);
        }
        throw err;
    }
    res.json({message:"Profile updated successfully"});
})

//change password: check the old password first, then hash the new one
userRouter.patch("/profile/password",userauth,async(req,res)=>{
    const { oldPassword, newPassword } = req.body||{};
    if(typeof oldPassword!=="string"||typeof newPassword!=="string"){
        throw new HttpError(400,"oldPassword and newPassword are required");
    }
    const user = req.user;
    if (!(await bcrypt.compare(oldPassword,user.password))) {
        throw new HttpError(400, "Current password is incorrect");
    }
    if(!validator.isStrongPassword(newPassword)){
        throw new HttpError(400,"please enter a strong password");
    }
    const hashedNewPassword = await bcrypt.hash(newPassword, 10);
    user.password = hashedNewPassword;
    await user.save();
    res.json({ message: "Password updated successfully" });
})

//delete the account, and the user's workouts, habits and habit logs with it
userRouter.delete("/profile",userauth,async(req,res)=>{
    const user = req.user;
    //the user goes last, so a failure part way can simply be retried
    await HabitLog.deleteMany({user:user._id});
    await Habit.deleteMany({user:user._id});
    await Workout.deleteMany({user:user._id});
    await user.deleteOne();

    res.clearCookie("accesstoken",options);
    res.clearCookie("refreshtoken",options);
    res.json({ message: "Account deleted successfully" });
})

module.exports = userRouter;
