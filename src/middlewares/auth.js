// YOUR TASK TODAY: the userAuth middleware. Write it your way.
//
// The only rule: put the logged-in user on req.user and call next(),
// because the workout and habit routers read req.user._id.
//
// Until you write it, this placeholder answers 501 so the app still starts.
const userAuth = (req, res, next) => {
  res.status(501).json({ message: "userAuth is not written yet" });
};

module.exports = { userAuth };
