const express = require("express");
const { User } = require("../models/user");
const { userauth } = require("../middlewares/auth");
const { HttpError } = require("../utils/errors");
const bcrypt = require("bcrypt");

const userRouter = express.Router();

// YOUR TASK: the profile routes. userauth has already put the logged-in user
// on req.user, so none of these need an id in the URL.
// Never send password or refreshtoken back (see safeUser in authrouter.js).

//get the logged in user's profile
userRouter.get("/profile",userauth,async(req,res)=>{
    try{
        const user = await User.findById(req.user.id);
        if(!user){
            throw new HttpError(404,"User not found");
        }
        res.json(user);
    }catch(err){
        res.status(500).json({error: err.message});
    }
})

//edit profile: firstName, lastName, age, gender (not emailId or password)
userRouter.patch("/profile",userauth,async(req,res)=>{
    if(updateProfileValidation(req)){
        res.status(400).json({error:"Invalid fields in body request"});
    }
    await User.findByIdAndUpdate(req.user.id,req.body,{new:true});
    res.json({message:"Profile updated successfully"});
})

//change password: check the old password first, then hash the new one
userRouter.patch("/profile/password",userauth,async(req,res)=>{
    const { oldPassword, newPassword } = req.body;
    const user = await User.findById(req.user.id);
    if (!user) {
        throw new HttpError(404, "User not found");
    }
    if (!(await user.comparePassword(oldPassword))) {
        throw new HttpError(400, "Current password is incorrect");
    }
    const hashedNewPassword = await bcrypt.hash(newPassword, 10);
    user.password = hashedNewPassword;
    await user.save();
    res.json({ message: "Password updated successfully" });
})

//delete the account, and the user's workouts, habits and habit logs with it
userRouter.delete("/profile",userauth,async(req,res)=>{
    const user = await User.findById(req.user.id);
    if (!user) {
        throw new HttpError(404, "User not found");
    }
    await user.deleteOne();
    res.json({ message: "Account deleted successfully" });

})

module.exports = userRouter;
